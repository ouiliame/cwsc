// SPDX-License-Identifier: GPL-3.0-or-later
// Native execution of scenario.json and cases adapted from Mars 216e0a83. See NOTICE.
use cosmwasm_std::{coins, Addr, Coin, Decimal, Uint128};
use cw_multi_test::{App, ContractWrapper, Executor};
use mars_credit_manager::mars_credit_manager::contract as manager;
use mars_oracle::mars_oracle::contract as oracle;
use mars_params::mars_params::contract as params;
use mars_red_bank::mars_red_bank::{
    contract as bank, implementation as math, types::InterestRateModel,
};
use serde_json::{json, Value};

const PARAMS: &str = "contract0";
const ORACLE: &str = "contract1";
const BANK: &str = "contract2";
const MANAGER: &str = "contract3";

fn scenario() -> Value {
    let raw = include_str!("../scenario.json");
    let s: Value = serde_json::from_str(raw).unwrap();
    let mut expanded = raw.to_string();
    for (name, slider) in s["parameters"].as_object().unwrap() {
        expanded = expanded.replace(&format!("${name}:string"), &slider["value"].to_string());
    }
    serde_json::from_str(&expanded).unwrap()
}

fn funds(value: &Value) -> Vec<Coin> {
    if value.is_null() {
        vec![]
    } else {
        serde_json::from_value(value.clone()).unwrap()
    }
}

fn query(app: &App, contract: &str, msg: Value) -> Value {
    app.wrap().query_wasm_smart(contract, &msg).unwrap()
}

fn balance(app: &App, address: &str, denom: &str) -> u128 {
    app.wrap()
        .query_balance(address, denom)
        .unwrap()
        .amount
        .u128()
}

fn positions(app: &App) -> Value {
    query(app, MANAGER, json!({"positions":{"account_id":"1"}}))
}

fn position(app: &App) -> Value {
    query(app, BANK, json!({"user_position":{"user":MANAGER}}))
}

fn execute(
    app: &mut App,
    user: &str,
    contract: &str,
    msg: Value,
    funds: &[Coin],
) -> Result<(), String> {
    app.execute_contract(
        Addr::unchecked(user),
        Addr::unchecked(contract),
        &msg,
        funds,
    )
    .map(|_| ())
    .map_err(|e| format!("{e:#}"))
}

// The gallery and the native test use the same transactions and block intervals.
fn through(n: usize) -> App {
    let s = scenario();
    let mut app = App::new(|router, _, storage| {
        for (name, amounts) in s["actors"].as_object().unwrap() {
            router
                .bank
                .init_balance(storage, &Addr::unchecked(name), funds(amounts))
                .unwrap();
        }
    });
    macro_rules! register {
        ($module:ident, $index:expr) => {
            assert_eq!(
                app.store_code(Box::new(ContractWrapper::new(
                    $module::execute,
                    $module::instantiate,
                    $module::query
                ))),
                $index
            )
        };
    }
    register!(params, 1);
    register!(oracle, 2);
    register!(bank, 3);
    register!(manager, 4);

    let steps = s["steps"].as_array().unwrap();
    for (i, step) in steps[..n].iter().enumerate() {
        if i != 0 {
            app.update_block(|b| {
                b.height += 1;
                b.time = b.time.plus_seconds(step["seconds"].as_u64().unwrap_or(5));
            });
        }
        let sender = step["sender"].as_str().unwrap();
        let msg = &step["msg"];
        let sent = funds(&step["funds"]);
        if let Some(id) = step["code"].as_u64() {
            let address = app
                .instantiate_contract(id, Addr::unchecked(sender), msg, &sent, "credit", None)
                .unwrap();
            assert_eq!(address.as_str(), format!("contract{}", id - 1));
        } else {
            let target = step["address"].as_str().unwrap();
            let result = execute(&mut app, sender, target, msg.clone(), &sent);
            if i + 1 == 14 {
                assert!(result
                    .unwrap_err()
                    .contains("Borrow exceeds maximum loan to value"));
                assert_eq!(positions(&app)["deposits"], json!([]));
                assert_eq!(positions(&app)["debts"][0]["amount"], "6000");
                assert_eq!(balance(&app, "alice", "uusdc"), 6000);
            } else {
                result.unwrap_or_else(|err| panic!("{}: {err}", step["label"]));
            }
        }
    }
    app
}

#[test]
fn gallery_interest_liquidation_and_withdrawal() {
    let app = through(15);
    assert_eq!(
        position(&app)["health_status"]["borrowing"]["liq_threshold_hf"],
        "0.913242009132420091"
    );
    assert_eq!(positions(&app)["debts"][0]["amount"], "6132");
    let market = json!({"market":{"denom":"uusdc"}});
    assert_eq!(query(&app, BANK, market.clone())["borrow_index"], "1");
    assert_eq!(query(&app, BANK, market.clone())["borrow_rate"], "0.04375");
    let app = through(17);
    assert_eq!(
        position(&app)["health_status"]["borrowing"]["liq_threshold_hf"],
        "1.200312989045383411"
    );
    let account = positions(&app);
    assert_eq!(account["debts"][0]["amount"], "639");
    assert_eq!(account["lends"], json!([{"denom":"uosmo","amount":"137"}]));
    assert_eq!(balance(&app, "bob", "uusdc"), 1507);
    assert_eq!(balance(&app, "bob", "uosmo"), 862);
    assert_eq!(balance(&app, BANK, "uusdc"), 11493);
    assert_eq!(balance(&app, BANK, "uosmo"), 138);
    assert_eq!(query(&app, BANK, market)["borrow_index"], "1.021875");
    let collector = query(&app, BANK, json!({"user_collaterals":{"user":"collector"}}));
    assert_eq!(collector[0]["amount"], "1");
    assert_eq!(collector[1]["amount"], "25");
}

#[test]
fn credit_account_ownership_repayment_and_reclaim() {
    let mut app = through(13);
    let reclaim = json!({"update_credit_account":{"account_id":"1","actions":[
        {"reclaim":{"denom":"uosmo","amount":{"exact":"1000"}}},
        {"withdraw":{"denom":"uosmo","amount":"account_balance"}}]}});
    let original = positions(&app);
    assert!(execute(&mut app, "bob", MANAGER, reclaim.clone(), &[])
        .unwrap_err()
        .contains("Not account owner"));
    assert!(execute(&mut app, "alice", MANAGER, reclaim.clone(), &[])
        .unwrap_err()
        .contains("liquidatable"));
    assert_eq!(positions(&app), original);
    execute(
        &mut app,
        "bob",
        MANAGER,
        json!({"repay_from_wallet":{"account_id":"1"}}),
        &coins(7000, "uusdc"),
    )
    .unwrap();
    assert_eq!(balance(&app, "bob", "uusdc"), 1000);
    assert_eq!(position(&app)["health_status"], "not_borrowing");
    execute(&mut app, "alice", MANAGER, reclaim, &[]).unwrap();
    assert_eq!(balance(&app, "alice", "uosmo"), 1000);
    assert_eq!(positions(&app)["lends"], json!([]));
    assert_eq!(
        query(&app, BANK, json!({"user_debts":{"user":MANAGER}})),
        json!([])
    );
}

#[test]
fn liquidation_requires_health_strictly_below_one() {
    let mut app = through(13);
    let price =
        json!({"set_price_source":{"denom":"uosmo","price_source":{"fixed":{"price":"7.5"}}}});
    assert!(execute(&mut app, "bob", ORACLE, price.clone(), &[])
        .unwrap_err()
        .contains("Unauthorized"));
    execute(&mut app, "owner", ORACLE, price, &[]).unwrap();
    let before = position(&app);
    assert_eq!(
        before["health_status"]["borrowing"]["liq_threshold_hf"],
        "1"
    );
    assert_eq!(before["weighted_max_ltv_collateral"], "5250");
    let liquidate = json!({"liquidate":{"user":MANAGER,"collateral_denom":"uosmo"}});
    assert!(
        execute(&mut app, "bob", BANK, liquidate, &coins(100, "uusdc"))
            .unwrap_err()
            .contains("healthy position")
    );
    assert_eq!(position(&app), before);
    assert_eq!(balance(&app, "bob", "uusdc"), 7000);
}

#[test]
fn params_and_payments_reject_invalid_inputs_atomically() {
    let mut app = through(11);
    let mut update = scenario()["steps"][4]["msg"].clone();
    assert!(execute(&mut app, "alice", PARAMS, update.clone(), &[])
        .unwrap_err()
        .contains("Unauthorized"));
    update["update_asset_params"]["add_or_update"]["params"]["liquidation_threshold"] =
        json!("0.70");
    assert!(execute(&mut app, "owner", PARAMS, update.clone(), &[])
        .unwrap_err()
        .contains("threshold"));
    assert!(execute(
        &mut app,
        "owner",
        PARAMS,
        json!({"update_target_health_factor":"0.99"}),
        &[]
    )
    .is_err());
    update["update_asset_params"]["add_or_update"]["params"]["liquidation_threshold"] =
        json!("0.8");
    update["update_asset_params"]["add_or_update"]["params"]["deposit_cap"] = json!("200");
    execute(&mut app, "owner", PARAMS, update, &[]).unwrap();
    let deposit = json!({"deposit":{}});
    assert!(execute(
        &mut app,
        "alice",
        BANK,
        deposit.clone(),
        &coins(201, "uosmo")
    )
    .unwrap_err()
    .contains("Deposit cap"));
    execute(&mut app, "alice", BANK, deposit, &coins(200, "uosmo")).unwrap();
    let borrow = json!({"borrow":{"denom":"uosmo","amount":"50"}});
    assert!(execute(&mut app, "alice", BANK, borrow, &[])
        .unwrap_err()
        .contains("Borrowing disabled"));
    let msg = json!({"update_credit_account":{"account_id":"1","actions":[{"deposit":{"amount":"350","denom":"uosmo"}}]}});
    assert!(
        execute(&mut app, "alice", MANAGER, msg, &coins(250, "uosmo"))
            .unwrap_err()
            .contains("Funds mismatch")
    );
    assert_eq!(balance(&app, "alice", "uosmo"), 800);
    assert_eq!(positions(&app)["deposits"], json!([]));
}

// Mars packages/interest-rate/src/lib.rs and packages/types/src/red_bank/interest_rate_model.rs.
#[test]
fn accumulated_index_and_scaled_amount_rounding() {
    assert_eq!(
        math::apply_interest(Decimal::percent(10), Decimal::percent(20), 15_768_000).unwrap(),
        Decimal::percent(11)
    );
    let index = Decimal::percent(300);
    for (debt, shares, underlying) in [
        (false, 33_333_333_333_333_333, 99_999_999_999),
        (true, 33_333_333_333_333_334, 100_000_000_001),
    ] {
        let scaled = math::scaled(Uint128::new(100_000_000_000), index, debt).unwrap();
        assert_eq!(scaled.u128(), shares);
        assert_eq!(
            math::underlying(scaled, index, debt).unwrap().u128(),
            underlying
        );
    }
    assert!(math::scaled(Uint128::MAX, index, false).is_err());
}

#[test]
fn interest_rates_calculation() {
    let model = InterestRateModel {
        optimal_utilization_rate: Decimal::percent(80),
        base: Decimal::zero(),
        slope_1: Decimal::percent(7),
        slope_2: Decimal::percent(45),
    };
    for (used, expected) in [
        (0, "0"),
        (79, "0.069125"),
        (80, "0.07"),
        (81, "0.0925"),
        (100, "0.52"),
    ] {
        assert_eq!(
            math::borrow_rate(model.clone(), Decimal::percent(used))
                .unwrap()
                .to_string(),
            expected
        );
    }
}

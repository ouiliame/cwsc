// Transactions go through the generated JSON entry points, including both
// instantiate replies. The chain runs every outgoing bank and Wasm message.
use cosmwasm_std::{coin, coins, to_json_binary, Addr, Coin};
use cw_multi_test::{App, ContractWrapper, Executor};
use serde_json::{json, Value};
use terraswap_factory::terraswap_factory::contract as factory;
use terraswap_pair::terraswap_pair::contract as pair;
use terraswap_token::terraswap_token::contract as token;

fn native(denom: &str) -> Value {
    json!({"native_token":{"denom":denom}})
}

fn asset(info: &Value, amount: u128) -> Value {
    json!({"info":info,"amount":amount.to_string()})
}

fn query(app: &App, contract: &Addr, msg: Value) -> Value {
    app.wrap().query_wasm_smart(contract, &msg).unwrap()
}

fn call(app: &mut App, contract: &Addr, msg: Value, funds: &[Coin]) -> Result<(), String> {
    app.execute_contract(Addr::unchecked("alice"), contract.clone(), &msg, funds)
        .map(|_| ())
        .map_err(|e| e.root_cause().to_string())
}

fn bank(app: &App, account: &str, denom: &str) -> u128 {
    app.wrap()
        .query_balance(account, denom)
        .unwrap()
        .amount
        .u128()
}

fn balance(app: &App, contract: &Addr, account: &str) -> u128 {
    query(app, contract, json!({"balance":{"address":account}}))["balance"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap()
}

fn send(pair: &Addr, amount: u128, hook: Value) -> Value {
    json!({"send":{"contract":pair,"amount":amount.to_string(),"msg":to_json_binary(&hook).unwrap()}})
}

struct Market {
    app: App,
    factory: Addr,
    pair: Addr,
    lp: Addr,
    right: Value,
}

fn create_pair(mixed: bool) -> Market {
    let mut app = App::new(|router, _, storage| {
        router
            .bank
            .init_balance(
                storage,
                &Addr::unchecked("alice"),
                vec![
                    coin(1_000_000, "uaaa"),
                    coin(1_000_000, "ubbb"),
                    coin(1_000_000, "uother"),
                ],
            )
            .unwrap();
    });
    let token_id = app.store_code(Box::new(ContractWrapper::new(
        token::execute,
        token::instantiate,
        token::query,
    )));
    let pair_id = app.store_code(Box::new(
        ContractWrapper::new(pair::execute, pair::instantiate, pair::query).with_reply(pair::reply),
    ));
    let factory_id = app.store_code(Box::new(
        ContractWrapper::new(factory::execute, factory::instantiate, factory::query)
            .with_reply(factory::reply),
    ));
    let factory = app
        .instantiate_contract(
            factory_id,
            Addr::unchecked("owner"),
            &json!({"pair_code_id":pair_id,"token_code_id":token_id}),
            &[],
            "factory",
            None,
        )
        .unwrap();
    let right = if mixed {
        let token = app
            .instantiate_contract(
                token_id,
                Addr::unchecked("alice"),
                &json!({"name":"Test token","symbol":"TEST","decimals":8,"minter":"alice"}),
                &[],
                "asset",
                None,
            )
            .unwrap();
        call(
            &mut app,
            &token,
            json!({"mint":{"recipient":"alice","amount":"400000"}}),
            &[],
        )
        .unwrap();
        json!({"token":{"contract_addr":token}})
    } else {
        native("ubbb")
    };
    let infos = json!([native("uaaa"), right]);
    let receipt = app
        .execute_contract(
            Addr::unchecked("alice"),
            factory.clone(),
            &json!({"create_pair":{"asset_infos":infos}}),
            &[],
        )
        .unwrap();
    let info = query(
        &app,
        &factory,
        json!({"pair":{"asset_infos":[right,native("uaaa")]}}),
    );
    assert_eq!(info["asset_infos"], infos);
    assert_eq!(
        info["asset_decimals"],
        if mixed { json!([6, 8]) } else { json!([6, 6]) }
    );
    let pair = Addr::unchecked(info["contract_addr"].as_str().unwrap());
    let lp = Addr::unchecked(info["liquidity_token"].as_str().unwrap());
    assert!(receipt.events.iter().any(|e| e.ty == "wasm-create_pair"
        && e.attributes
            .iter()
            .any(|a| a.key == "pair" && a.value == pair.as_str())));
    assert_eq!(query(&app, &pair, json!({"pair":{}})), info);
    assert_eq!(
        query(&app, &lp, json!({"minter":{}}))["minter"],
        pair.as_str()
    );
    Market {
        app,
        factory,
        pair,
        lp,
        right,
    }
}

fn provide(right: &Value, a: u128, b: u128) -> Value {
    // The deposit and the bank coins arrive in opposite orders.
    json!({"provide_liquidity":{
        "assets":[asset(right,b),asset(&native("uaaa"),a)],"slippage_tolerance":"0.01"
    }})
}

fn swap(info: &Value, amount: u128, limit: &str) -> Value {
    json!({"swap":{"offer_asset":asset(info,amount),"max_spread":limit}})
}

fn check_pool(app: &App, pair: &Addr, lp: &Addr, a: u128, b: u128, shares: u128) {
    let pool = query(app, pair, json!({"pool":{}}));
    assert_eq!(pool["assets"][0]["amount"], a.to_string());
    assert_eq!(pool["assets"][1]["amount"], b.to_string());
    assert_eq!(pool["total_share"], shares.to_string());
    assert_eq!(balance(app, lp, "alice"), shares);
    assert_eq!(balance(app, lp, pair.as_str()), 0);
    assert_eq!(bank(app, pair.as_str(), "uaaa"), a);
    if let Some(token) = pool["assets"][1]["info"]["token"]["contract_addr"].as_str() {
        assert_eq!(balance(app, &Addr::unchecked(token), pair.as_str()), b);
    } else {
        assert_eq!(bank(app, pair.as_str(), "ubbb"), b);
    }
}

#[test]
fn factory_creates_one_pair_and_rejects_duplicates() {
    let Market {
        mut app,
        factory,
        pair,
        lp,
        right,
    } = create_pair(false);
    check_pool(&app, &pair, &lp, 0, 0, 0);
    assert_eq!(
        call(
            &mut app,
            &factory,
            json!({"create_pair":{"asset_infos":[right,native("uaaa")]}}),
            &[]
        )
        .unwrap_err(),
        "DuplicatePair"
    );
    assert_eq!(
        call(
            &mut app,
            &factory,
            json!({"create_pair":{"asset_infos":[right,right]}}),
            &[]
        )
        .unwrap_err(),
        "DuplicateAsset"
    );
    assert_eq!(
        call(
            &mut app,
            &factory,
            json!({"update_config":{"pair_code_id":0}}),
            &[]
        )
        .unwrap_err(),
        "Unauthorized"
    );
    assert_eq!(
        call(
            &mut app,
            &lp,
            json!({"mint":{"recipient":"alice","amount":"1"}}),
            &[]
        )
        .unwrap_err(),
        "Unauthorized"
    );
}

#[test]
fn native_swaps_both_ways_and_withdrawal() {
    let Market {
        mut app,
        pair,
        lp,
        right,
        ..
    } = create_pair(false);
    for n in 1..=2 {
        call(
            &mut app,
            &pair,
            provide(&right, 50000, 200000),
            &[coin(50000, "uaaa"), coin(200000, "ubbb")],
        )
        .unwrap();
        check_pool(&app, &pair, &lp, 50000 * n, 200000 * n, 100000 * n);
    }
    // floor(400000 * 10000 / 110000) = 36363. The pool keeps 109.
    let quote = query(
        &app,
        &pair,
        json!({"simulation":{"offer_asset":asset(&native("uaaa"),10000)}}),
    );
    assert_eq!(
        quote,
        json!({"return_amount":"36254","spread_amount":"3637","commission_amount":"109"})
    );
    let reverse = query(
        &app,
        &pair,
        json!({"reverse_simulation":{"ask_asset":asset(&right,36254)}}),
    );
    assert_eq!(reverse["offer_amount"], "10000");
    call(
        &mut app,
        &pair,
        swap(&native("uaaa"), 10000, "0.10"),
        &coins(10000, "uaaa"),
    )
    .unwrap();
    assert_eq!(bank(&app, "alice", "ubbb"), 636254);
    check_pool(&app, &pair, &lp, 110000, 363746, 200000);
    call(
        &mut app,
        &pair,
        swap(&right, 20000, "0.10"),
        &coins(20000, "ubbb"),
    )
    .unwrap();
    assert_eq!(bank(&app, "alice", "uaaa"), 895715);
    check_pool(&app, &pair, &lp, 104285, 383746, 200000);
    let withdraw = send(&pair, 100000, json!({"withdraw_liquidity":{}}));
    call(&mut app, &lp, withdraw.clone(), &[]).unwrap();
    check_pool(&app, &pair, &lp, 52143, 191873, 100000);
    call(&mut app, &lp, withdraw, &[]).unwrap();
    check_pool(&app, &pair, &lp, 0, 0, 0);
    assert_eq!(bank(&app, "alice", "uaaa"), 1000000);
    assert_eq!(bank(&app, "alice", "ubbb"), 1000000);
}

#[test]
fn wrong_assets_slippage_and_forged_hooks_roll_back() {
    let Market {
        mut app,
        pair,
        lp,
        right,
        ..
    } = create_pair(false);
    call(
        &mut app,
        &pair,
        provide(&right, 100000, 100000),
        &[coin(100000, "uaaa"), coin(100000, "ubbb")],
    )
    .unwrap();
    let other = native("uother");
    for (msg, funds, reason) in [
        (
            provide(&other, 10, 10),
            vec![coin(10, "uaaa"), coin(10, "uother")],
            "AssetMismatch",
        ),
        (
            provide(&right, 10, 20),
            vec![coin(10, "uaaa"), coin(20, "ubbb")],
            "Slippage",
        ),
        (
            swap(&other, 1000, "0.10"),
            coins(1000, "uother"),
            "AssetMismatch",
        ),
        (
            swap(&right, 1000, "0.10"),
            coins(999, "ubbb"),
            "FundsMismatch",
        ),
        (
            swap(&right, 1000, "0.10"),
            vec![coin(1000, "ubbb"), coin(1, "uother")],
            "FundsMismatch",
        ),
        (
            swap(&right, 10000, "0.01"),
            coins(10000, "ubbb"),
            "Slippage",
        ),
        (
            json!({"receive":{"sender":"alice","amount":"5000","msg":to_json_binary(&json!({"withdraw_liquidity":{}})).unwrap()}}),
            vec![],
            "Unauthorized",
        ),
        (
            json!({"exchange":{"sender":"alice","offer":asset(&right,100)}}),
            vec![],
            "Unauthorized",
        ),
    ] {
        assert_eq!(call(&mut app, &pair, msg, &funds).unwrap_err(), reason);
        check_pool(&app, &pair, &lp, 100000, 100000, 100000);
        assert_eq!(bank(&app, "alice", "uaaa"), 900000);
        assert_eq!(bank(&app, "alice", "ubbb"), 900000);
        assert_eq!(bank(&app, "alice", "uother"), 1000000);
    }
}

#[test]
fn token_swap_hooks_and_failed_transfer_from() {
    let Market {
        mut app,
        pair,
        lp,
        right,
        ..
    } = create_pair(true);
    let token = Addr::unchecked(right["token"]["contract_addr"].as_str().unwrap());
    let deposit = provide(&right, 100000, 100000);
    assert_eq!(
        call(&mut app, &pair, deposit.clone(), &coins(100000, "uaaa")).unwrap_err(),
        "InsufficientAllowance"
    );
    check_pool(&app, &pair, &lp, 0, 0, 0);
    call(
        &mut app,
        &token,
        json!({"increase_allowance":{"spender":pair,"amount":"100000"}}),
        &[],
    )
    .unwrap();
    call(&mut app, &pair, deposit, &coins(100000, "uaaa")).unwrap();
    assert_eq!(
        query(
            &app,
            &token,
            json!({"allowance":{"owner":"alice","spender":pair}})
        ),
        "0"
    );
    check_pool(&app, &pair, &lp, 100000, 100000, 100000);
    call(
        &mut app,
        &pair,
        swap(&native("uaaa"), 10000, "0.10"),
        &coins(10000, "uaaa"),
    )
    .unwrap();
    check_pool(&app, &pair, &lp, 110000, 90937, 100000);
    assert_eq!(balance(&app, &token, "alice"), 309063);
    call(
        &mut app,
        &token,
        send(&pair, 5000, json!({"swap":{"max_spread":"0.10"}})),
        &[],
    )
    .unwrap();
    check_pool(&app, &pair, &lp, 104285, 95937, 100000);
    assert_eq!(bank(&app, "alice", "uaaa"), 895715);
    call(
        &mut app,
        &lp,
        send(&pair, 100000, json!({"withdraw_liquidity":{}})),
        &[],
    )
    .unwrap();
    check_pool(&app, &pair, &lp, 0, 0, 0);
    assert_eq!(balance(&app, &token, "alice"), 400000);
    assert_eq!(bank(&app, "alice", "uaaa"), 1000000);
}

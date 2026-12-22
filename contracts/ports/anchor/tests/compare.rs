// Modified test cases from Anchor Protocol e8853fa. See NOTICE and LICENSE.
use cosmwasm_bignumber::{Decimal256, Uint256};
use cosmwasm_std::{testing as legacy, Uint128};
use cw15::{testing as local, to_json_binary, Addr, ContractResult, SystemResult};
use serde_json::{json, Value};

#[allow(dead_code)]
#[path = "../build/upstream/contracts/liquidation/src/testing/mock_querier.rs"]
mod liquidation_mock;
#[allow(dead_code)]
#[path = "../build/upstream/contracts/market/src/testing/mock_querier.rs"]
mod market_mock;
#[allow(dead_code)]
#[path = "../build/upstream/contracts/overseer/src/testing/mock_querier.rs"]
mod overseer_mock;

fn decode<T: serde::de::DeserializeOwned>(v: &Value) -> T {
    serde_json::from_value(v.clone()).unwrap()
}
fn json_reply(v: Value) -> cw15::QuerierResult {
    SystemResult::Ok(ContractResult::Ok(to_json_binary(&v).unwrap()))
}

// Each pair has independent storage. Decode identical JSON through both message enums.
macro_rules! initialize {
    ($a:ident, $b:ident, $msg:expr, $seed:expr) => {{
        let msg = $msg;
        let a = original::instantiate(
            $a.as_mut(),
            legacy::mock_env(),
            legacy::mock_info("addr0000", &cosmwasm_std::coins($seed, "uusd")),
            decode(&msg),
        )
        .unwrap();
        let b = port::instantiate(
            $b.as_mut(),
            local::mock_env(),
            local::mock_info("addr0000", &cw15::coins($seed, "uusd")),
            decode(&msg),
        )
        .unwrap();
        assert_eq!(a.messages.len(), b.messages.len());
    }};
    ($a:ident, $b:ident, $msg:expr) => {{
        let msg = $msg;
        original::instantiate(
            $a.as_mut(),
            legacy::mock_env(),
            legacy::mock_info("addr0000", &[]),
            decode(&msg),
        )
        .unwrap();
        port::instantiate(
            $b.as_mut(),
            local::mock_env(),
            local::mock_info("addr0000", &[]),
            decode(&msg),
        )
        .unwrap();
    }};
}

macro_rules! execute {
    ($a:ident, $b:ident, $who:expr, $msg:expr, $payment:expr, $advance:expr) => {{
        let msg = $msg;
        let mut old_env = legacy::mock_env();
        let mut env = local::mock_env();
        old_env.block.height += $advance;
        env.block.height += $advance;
        let (n, denom) = $payment;
        let old_funds = if n > 0 {
            cosmwasm_std::coins(n, denom)
        } else {
            vec![]
        };
        let funds = if n > 0 { cw15::coins(n, denom) } else { vec![] };
        let a = original::execute(
            $a.as_mut(),
            old_env,
            legacy::mock_info($who, &old_funds),
            decode(&msg),
        );
        let b = port::execute(
            $b.as_mut(),
            env,
            local::mock_info($who, &funds),
            decode(&msg),
        );
        assert_eq!(a.is_ok(), b.is_ok(), "message {msg}: {a:?} / {b:?}");
        a.ok().zip(b.ok())
    }};
    ($a:ident, $b:ident, $who:expr, $msg:expr) => {
        execute!($a, $b, $who, $msg, (0, "uusd"), 0)
    };
}
macro_rules! query {
    ($a:ident, $b:ident, $msg:expr) => {{
        let msg = $msg;
        let a = original::query($a.as_ref(), legacy::mock_env(), decode(&msg)).unwrap();
        let b = port::query($b.as_ref(), local::mock_env(), decode(&msg)).unwrap();
        let answer: Value = serde_json::from_slice(&a).unwrap();
        assert_eq!(
            answer,
            serde_json::from_slice::<Value>(&b).unwrap(),
            "{msg}"
        );
        answer
    }};
}

#[test]
fn interest_model_initialization_and_owner_change() {
    use anchor_interest_model::anchor_interest_model::contract as port;
    use moneymarket_interest_model::contract as original;
    let mut a = legacy::mock_dependencies(&[]);
    let mut b = local::mock_dependencies();
    initialize!(
        a,
        b,
        json!({"owner":"owner0000","base_rate":"0.1","interest_multiplier":"0.1"})
    );
    assert_eq!(query!(a, b, json!({"config":{}}))["base_rate"], "0.1");
    for (cash, loans, reserves, rate) in [
        ("1000000", "500000", "100000", "0.135714285714285714"),
        ("0", "0", "0", "0.1"),
    ] {
        let msg = json!({"borrow_rate":{"market_balance":cash,"total_liabilities":loans,"total_reserves":reserves}});
        assert_eq!(query!(a, b, msg)["rate"], rate);
    }
    execute!(
        a,
        b,
        "owner0000",
        json!({"update_config":{"owner":"owner0001"}})
    )
    .unwrap();
    assert_eq!(query!(a, b, json!({"config":{}}))["owner"], "owner0001");
    assert!(execute!(
        a,
        b,
        "owner0000",
        json!({"update_config":{"base_rate":"0.01","interest_multiplier":"0.01"}})
    )
    .is_none());
}

#[test]
fn oracle_feeder_authority_and_cross_price() {
    use anchor_oracle::anchor_oracle::contract as port;
    use moneymarket_oracle::contract as original;
    let mut a = legacy::mock_dependencies(&[]);
    let mut b = local::mock_dependencies();
    initialize!(a, b, json!({"owner":"owner0000","base_asset":"base0000"}));
    assert_eq!(query!(a, b, json!({"config":{}}))["base_asset"], "base0000");
    for asset in ["mAAPL", "mGOGL"] {
        let register = json!({"register_feeder":{"asset":asset,"feeder":"feeder0000"}});
        assert!(execute!(a, b, "addr0000", register.clone()).is_none());
        execute!(a, b, "owner0000", register).unwrap();
        query!(a, b, json!({"feeder":{"asset":asset}}));
    }
    let feed = json!({"feed_price":{"prices":[["mAAPL","1.2"],["mGOGL","2.2"]]}});
    execute!(a, b, "feeder0000", feed.clone()).unwrap();
    assert!(execute!(a, b, "addr0001", feed).is_none());
    assert_eq!(
        query!(a, b, json!({"price":{"base":"mAAPL","quote":"base0000"}}))["rate"],
        "1.2"
    );
    assert_eq!(
        query!(a, b, json!({"price":{"base":"mGOGL","quote":"mAAPL"}}))["rate"],
        "1.833333333333333333"
    );
    execute!(
        a,
        b,
        "owner0000",
        json!({"update_config":{"owner":"owner0001"}})
    )
    .unwrap();
    assert!(execute!(a, b, "owner0000", json!({"update_config":{}})).is_none());
    query!(a, b, json!({"config":{}}));
}

#[test]
fn custody_deposit_lock_and_withdrawal() {
    use anchor_custody::anchor_custody::contract as port;
    use moneymarket_custody_base::contract as original;
    let mut a = legacy::mock_dependencies(&[]);
    let mut b = local::mock_dependencies();
    initialize!(
        a,
        b,
        json!({"owner":"owner","collateral_token":"token","overseer_contract":"overseer",
        "market_contract":"market","reward_contract":"reward","liquidation_contract":"liquidation",
        "stable_denom":"uusd","basset_info":{"name":"token","symbol":"token","decimals":6}})
    );
    query!(a, b, json!({"config":{}}));
    let deposit = json!({"receive":{"sender":"addr0000","amount":"100","msg":to_json_binary(&json!({"deposit_collateral":{}})).unwrap()}});
    assert!(execute!(a, b, "addr0000", deposit.clone()).is_none());
    let (left, right) = execute!(a, b, "token", deposit).unwrap();
    assert_eq!(json!(left.attributes), json!(right.attributes));
    let lock = |n: u32| json!({"lock_collateral":{"borrower":"addr0000","amount":n.to_string()}});
    assert!(execute!(a, b, "addr0000", lock(50)).is_none());
    assert!(execute!(a, b, "overseer", lock(200)).is_none());
    execute!(a, b, "overseer", lock(50)).unwrap();
    let borrower = json!({"borrower":{"address":"addr0000"}});
    assert_eq!(query!(a, b, borrower.clone())["spendable"], "50");
    assert!(execute!(
        a,
        b,
        "addr0000",
        json!({"withdraw_collateral":{"amount":"51"}})
    )
    .is_none());
    execute!(
        a,
        b,
        "addr0000",
        json!({"withdraw_collateral":{"amount":"50"}})
    )
    .unwrap();
    assert_eq!(query!(a, b, borrower.clone())["balance"], "50");
    execute!(
        a,
        b,
        "overseer",
        json!({"unlock_collateral":{"borrower":"addr0000","amount":"50"}})
    )
    .unwrap();
    assert_eq!(query!(a, b, borrower)["spendable"], "50");
    execute!(a, b, "overseer", json!({"distribute_rewards":{}})).unwrap();
}

#[test]
fn liquidation_amounts_and_bid_payments() {
    use anchor_liquidation::anchor_liquidation::contract as port;
    use moneymarket_liquidation::contract as original;
    let mut a = liquidation_mock::mock_dependencies(&[]);
    let mut b = local::mock_dependencies();
    let now = legacy::mock_env().block.time.seconds();
    a.querier.with_tax(
        cosmwasm_std::Decimal::percent(1),
        &[(&"uusd".into(), &Uint128::new(1000000))],
    );
    a.querier.with_oracle_price(&[(
        &("asset0000".into(), "uusd".into()),
        &(Decimal256::percent(50), now, now),
    )]);
    b.querier.update_wasm(move |_| {
        json_reply(json!({"rate":"0.5","last_updated_base":now,"last_updated_quote":now}))
    });
    let init = json!({"owner":"owner0000","oracle_contract":"oracle0000","stable_denom":"uusd",
        "safe_ratio":"0.1","bid_fee":"0.01","max_premium_rate":"0.05","liquidation_threshold":"100000000","price_timeframe":60});
    original::instantiate(
        a.as_mut(),
        legacy::mock_env(),
        legacy::mock_info("addr0000", &[]),
        decode(&init),
    )
    .unwrap();
    let mut local_init = init;
    local_init["tax_rate"] = json!("0.01");
    local_init["tax_cap"] = json!("1000000");
    port::instantiate(
        b.as_mut(),
        local::mock_env(),
        local::mock_info("addr0000", &[]),
        decode(&local_init),
    )
    .unwrap();
    query!(a, b, json!({"config":{}}));
    for (debt, limit, price) in [("931095", "900000", "0.1"), ("100000", "1000000", "1")] {
        query!(
            a,
            b,
            json!({"liquidation_amount":{"borrow_amount":debt,"borrow_limit":limit,
            "collaterals":[["token0000","1000000"]],"collateral_prices":[price]}})
        );
    }
    let quote = query!(
        a,
        b,
        json!({"liquidation_amount":{"borrow_amount":"1000000","borrow_limit":"99999",
        "collaterals":[["token0000","1000000"],["token0001","2000000"],["token0002","3000000"]],
        "collateral_prices":["0.5","0.5","0.5"]}})
    );
    assert_eq!(quote["collaterals"][2][1], "1074004");
    let bid = |premium: &str| json!({"submit_bid":{"collateral_token":"asset0000","premium_rate":premium}});
    assert!(execute!(a, b, "addr0000", bid("0.2")).is_none());
    assert!(execute!(a, b, "addr0000", bid("0.01")).is_none());
    execute!(a, b, "addr0000", bid("0.01"), (1000000, "uusd"), 0).unwrap();
    let check = json!({"bid":{"collateral_token":"asset0000","bidder":"addr0000"}});
    query!(a, b, check.clone());
    let hook=to_json_binary(&json!({"execute_bid":{"liquidator":"addr0000","fee_address":"fee0000","repay_address":"repay0000"}})).unwrap();
    let receive = |n: &str| json!({"receive":{"sender":"addr0001","amount":n,"msg":hook}});
    assert!(execute!(a, b, "asset0000", receive("2020206")).is_none());
    let (x, y) = execute!(a, b, "asset0000", receive("1000000")).unwrap();
    assert_eq!(json!(x.messages), json!(y.messages));
    assert_eq!(query!(a, b, check.clone())["amount"], "505000");
    execute!(
        a,
        b,
        "addr0000",
        json!({"retract_bid":{"collateral_token":"asset0000","amount":"5000"}})
    )
    .unwrap();
    assert_eq!(query!(a, b, check)["amount"], "500000");
}

#[test]
fn market_deposit_exchange_rate_and_interest() {
    use anchor_market::anchor_market::{contract as port, state as new};
    use moneymarket_market::{contract as original, state as old};
    let mut a = market_mock::mock_dependencies(&cosmwasm_std::coins(2000000, "uusd"));
    let mut b = local::mock_dependencies_with_balance(&cw15::coins(2000000, "uusd"));
    initialize!(
        a,
        b,
        json!({"owner_addr":"owner","stable_denom":"uusd","aterra_code_id":123,"anc_emission_rate":"1","max_borrow_factor":"1"}),
        1000000
    );
    original::register_aterra(a.as_mut(), cosmwasm_std::Addr::unchecked("at-uusd")).unwrap();
    new::TOKEN
        .save(&mut b.storage, &Addr::unchecked("at-uusd"))
        .unwrap();
    execute!(a,b,"owner",json!({"register_contracts":{"overseer_contract":"overseer","interest_model":"interest",
        "distribution_model":"distribution","collector_contract":"collector","distributor_contract":"distributor"}})).unwrap();

    let set_supply = |q: &mut cw15::testing::MockQuerier, supply: &str| {
        let supply = supply.to_owned();
        q.update_wasm(move |request|match request {
            cw15::WasmQuery::Smart{contract_addr,..}=>json_reply(match contract_addr.as_str(){
                "at-uusd"=>json!({"name":"Anchor Terra USD","symbol":"aUST","decimals":6,"total_supply":supply}),
                "overseer"=>json!({"threshold_deposit_rate":"1","target_deposit_rate":"0.01"}),
                "interest"=>json!({"rate":"0.01"}),
                _=>panic!("unexpected query {request:?}")
            }),
            _=>panic!("unexpected query {request:?}")
        });
    };
    a.querier.with_token_balances(&[(
        &"at-uusd".into(),
        &[(&"holder".into(), &Uint128::new(1000000))],
    )]);
    a.querier
        .with_borrow_rate(&[(&"interest".into(), &Decimal256::percent(1))]);
    set_supply(&mut b.querier, "1000000");
    assert!(execute!(
        a,
        b,
        "addr0000",
        json!({"deposit_stable":{}}),
        (123, "ukrw"),
        0
    )
    .is_none());
    assert!(execute!(a, b, "addr0000", json!({"deposit_stable":{}})).is_none());
    let deposit = json!({"deposit_stable":{}});
    let (x, y) = execute!(a, b, "addr0000", deposit.clone(), (1000000, "uusd"), 0).unwrap();
    assert_eq!(json!(x.attributes), json!(y.attributes));
    assert_eq!(json!(x.messages), json!(y.messages));
    let redeem = json!({"receive":{"sender":"addr0000","amount":"1000000","msg":to_json_binary(&json!({"redeem_stable":{}})).unwrap()}});
    assert!(execute!(a, b, "addr0000", redeem.clone()).is_none());
    let (x, y) = execute!(a, b, "at-uusd", redeem).unwrap();
    assert_eq!(json!(x.messages), json!(y.messages));

    // deposit_ut.rs and tests.rs set up an exchange rate of 0.5.
    let mut old_book = old::read_state(&a.storage).unwrap();
    old_book.total_liabilities = Decimal256::from_uint256(50000u128);
    old_book.total_reserves = Decimal256::from_uint256(550000u128);
    old_book.prev_exchange_rate = Decimal256::percent(50);
    old::store_state(&mut a.storage, &old_book).unwrap();
    let mut book = new::BOOK.load(&b.storage).unwrap();
    book.total_liabilities = "50000".parse().unwrap();
    book.total_reserves = "550000".parse().unwrap();
    book.prev_exchange_rate = cw15::Decimal::percent(50);
    new::BOOK.save(&mut b.storage, &book).unwrap();
    let (x, y) = execute!(a, b, "addr0000", deposit, (1000000, "uusd"), 0).unwrap();
    assert_eq!(json!(x.messages), json!(y.messages));
    assert_eq!(json!(x.attributes), json!(y.attributes));
    assert_eq!(y.attributes[2].value, "2000000");

    // borrow_ut.rs projects 100 blocks with a 1% rate and 1,000 incoming uusd.
    let height = legacy::mock_env().block.height + 100;
    set_supply(&mut b.querier, "2000000");
    a.querier.with_token_balances(&[(
        &"at-uusd".into(),
        &[(&"holder".into(), &Uint128::new(2000000))],
    )]);
    old_book.total_liabilities = Decimal256::from_uint256(1000000u128);
    old_book.total_reserves = Decimal256::zero();
    old_book.prev_exchange_rate = Decimal256::one();
    old_book.prev_aterra_supply = Uint256::zero();
    old::store_state(&mut a.storage, &old_book).unwrap();
    book.total_liabilities = "1000000".parse().unwrap();
    book.total_reserves = cw15::Decimal::zero();
    book.prev_exchange_rate = cw15::Decimal::one();
    book.prev_aterra_supply = cw15::Uint128::zero();
    new::BOOK.save(&mut b.storage, &book).unwrap();
    let (x, y) = execute!(
        a,
        b,
        "addr0000",
        json!({"deposit_stable":{}}),
        (1000, "uusd"),
        100
    )
    .unwrap();
    assert_eq!(json!(x.attributes), json!(y.attributes));
    let before = old::read_state(&a.storage).unwrap();
    let after = new::BOOK.load(&b.storage).unwrap();
    assert_eq!(
        before.prev_exchange_rate.to_string(),
        after.prev_exchange_rate.to_string()
    );
    assert_eq!(after.prev_exchange_rate.to_string(), "1.9995");
    assert_eq!(after.last_interest_updated, height);
    assert_eq!(after.global_interest_index.to_string(), "2");
    assert_eq!(after.total_liabilities.to_string(), "2000000");

    // Excess interest belongs to the collector. Projecting it leaves storage unchanged.
    old_book.total_liabilities = Decimal256::zero();
    old_book.prev_aterra_supply = Uint256::from(2000000u128);
    old::store_state(&mut a.storage, &old_book).unwrap();
    book.total_liabilities = cw15::Decimal::zero();
    book.prev_aterra_supply = cw15::Uint128::new(2000000);
    new::BOOK.save(&mut b.storage, &book).unwrap();
    a.querier.update_balance(
        legacy::MOCK_CONTRACT_ADDR,
        cosmwasm_std::coins(6000000, "uusd"),
    );
    b.querier
        .update_balance(local::MOCK_CONTRACT_ADDR, cw15::coins(6000000, "uusd"));
    let msg = json!({"state":{"block_height":height}});
    let left = original::query(a.as_ref(), legacy::mock_env(), decode(&msg)).unwrap();
    let right = port::query(b.as_ref(), local::mock_env(), decode(&msg)).unwrap();
    let original: Value = serde_json::from_slice(&left).unwrap();
    let current: Value = serde_json::from_slice(&right).unwrap();
    for (key, v) in current.as_object().unwrap() {
        assert_eq!(v, &original[key], "{key}");
    }
    assert_eq!(current["total_reserves"], "2000000");
    assert_eq!(current["prev_exchange_rate"], "2");
    assert_eq!(new::BOOK.load(&b.storage).unwrap(), book);
}

#[test]
fn overseer_limit_epoch_and_dynamic_rate() {
    use anchor_overseer::anchor_overseer::contract as port;
    use moneymarket_overseer::contract as original;
    let reserve = 10000000000u128;
    let mut a = overseer_mock::mock_dependencies(&cosmwasm_std::coins(reserve, "uusd"));
    let mut b = local::mock_dependencies_with_balance(&cw15::coins(reserve, "uusd"));
    let now = legacy::mock_env().block.time.seconds();
    a.querier.with_oracle_price(&[(
        &("bluna".into(), "uusd".into()),
        &(Decimal256::from_uint256(1000u128), now, now),
    )]);
    a.querier.with_epoch_state(&[(
        &"market".into(),
        &(Uint256::from(1000000u64), Decimal256::percent(120)),
    )]);
    b.querier.update_wasm(move |request| match request {
        cw15::WasmQuery::Smart { contract_addr, .. } if contract_addr == "oracle" => {
            json_reply(json!({"rate":"1000","last_updated_base":now,"last_updated_quote":now}))
        }
        cw15::WasmQuery::Smart { contract_addr, .. } if contract_addr == "market" => {
            json_reply(json!({"exchange_rate":"1.2","aterra_supply":"1000000"}))
        }
        _ => panic!("unexpected query {request:?}"),
    });
    initialize!(
        a,
        b,
        json!({"owner_addr":"owner","oracle_contract":"oracle","market_contract":"market",
      "liquidation_contract":"liquidation","collector_contract":"collector","stable_denom":"uusd",
      "epoch_period":86400,"threshold_deposit_rate":"0.000001","target_deposit_rate":"0.000001",
      "buffer_distribution_factor":"0.2","anc_purchase_factor":"0.2","price_timeframe":60,
      "dyn_rate_epoch":86400,"dyn_rate_maxchange":"0.03","dyn_rate_yr_increase_expectation":"0.01",
      "dyn_rate_min":"0","dyn_rate_max":"1"})
    );
    execute!(
        a,
        b,
        "owner",
        json!({"whitelist":{"name":"bluna","symbol":"bluna","collateral_token":"bluna",
       "custody_contract":"custody_bluna","max_ltv":"0.6"}})
    )
    .unwrap();
    let (x, y) = execute!(
        a,
        b,
        "addr0000",
        json!({"lock_collateral":{"collaterals":[["bluna","1000"]]}})
    )
    .unwrap();
    assert_eq!(json!(x.messages), json!(y.messages));
    let limit = query!(
        a,
        b,
        json!({"borrow_limit":{"borrower":"addr0000","block_time":now}})
    );
    assert_eq!(limit["borrow_limit"], "600000");
    query!(a, b, json!({"collaterals":{"borrower":"addr0000"}}));
    let epoch = json!({"execute_epoch_operations":{}});
    assert!(execute!(a, b, "owner", epoch.clone()).is_none());
    let (x, y) = execute!(a, b, "owner", epoch, (0, "uusd"), 86400).unwrap();
    assert_eq!(json!(x.messages), json!(y.messages));
    let update = json!({"update_epoch_state":{"interest_buffer":"10000000000","distributed_interest":"1000000"}});
    assert!(execute!(a, b, "owner", update.clone()).is_none());
    let (x, y) = execute!(a, b, legacy::MOCK_CONTRACT_ADDR, update, (0, "uusd"), 86400).unwrap();
    assert_eq!(json!(x.messages), json!(y.messages));
    assert_eq!(
        query!(a, b, json!({"epoch_state":{}}))["deposit_rate"],
        "0.000002314814814814"
    );
    query!(a, b, json!({"dynrate_state":{}}));
    let msg = json!({"config":{}});
    let left = original::query(a.as_ref(), legacy::mock_env(), decode(&msg)).unwrap();
    let right = port::query(b.as_ref(), local::mock_env(), decode(&msg)).unwrap();
    let old: Value = serde_json::from_slice(&left).unwrap();
    let current: Value = serde_json::from_slice(&right).unwrap();
    for key in ["target_deposit_rate", "threshold_deposit_rate"] {
        assert_eq!(old[key], current[key]);
    }
}

mod scenario;

// Replay the gallery's block intervals against both market implementations.
// The borrower query multiplies and rounds down *before* dividing by the index.
#[test]
fn gallery_loan_rounding_and_repayment() {
    use anchor_market::anchor_market::{contract as port, state as new};
    use moneymarket_market::contract as original;
    let gallery: Value = serde_json::from_str(include_str!("../scenario.json")).unwrap();
    let message = |step: usize| gallery["steps"][step - 1]["msg"].clone();
    let mut a = market_mock::mock_dependencies(&cosmwasm_std::coins(2000000, "uusd"));
    let mut b = local::mock_dependencies_with_balance(&cw15::coins(2000000, "uusd"));
    initialize!(a, b, message(4), 1000000);
    original::register_aterra(a.as_mut(), cosmwasm_std::Addr::unchecked("contract4")).unwrap();
    new::TOKEN
        .save(&mut b.storage, &Addr::unchecked("contract4"))
        .unwrap();
    execute!(a, b, "owner", message(8)).unwrap();
    a.querier
        .with_borrow_limit(&[(&"bob".into(), &Uint256::from(600000u64))]);
    a.querier.with_borrow_rate(&[(
        &"contract1".into(),
        &Decimal256::from_ratio(75u64, 100000u64),
    )]);
    let set_supply = |q: &mut cw15::testing::MockQuerier, supply: u128| {
        q.update_wasm(move |request| {
            let cw15::WasmQuery::Smart{msg,..} = request else {panic!("unexpected query {request:?}")};
            let msg:Value=serde_json::from_slice(msg).unwrap();
            json_reply(match msg.as_object().unwrap().keys().next().unwrap().as_str(){
                "token_info"=>json!({"name":"Anchor Terra USD","symbol":"aUST","decimals":6,"total_supply":supply.to_string()}),
                "config"=>json!({"threshold_deposit_rate":"1","target_deposit_rate":"0.01"}),
                "borrow_rate"=>json!({"rate":"0.00075"}),
                "borrow_limit"=>json!({"borrower":"bob","borrow_limit":"600000"}),
                _=>panic!("unexpected query {msg}"),
            })
        });
    };
    a.querier.with_token_balances(&[(
        &"contract4".into(),
        &[(&"holder".into(), &Uint128::new(1000000))],
    )]);
    set_supply(&mut b.querier, 1000000);
    execute!(a, b, "alice", message(12), (1000000, "uusd"), 12 - 4).unwrap();
    a.querier.with_token_balances(&[(
        &"contract4".into(),
        &[(&"holder".into(), &Uint128::new(2000000))],
    )]);
    set_supply(&mut b.querier, 2000000);
    let settlement = json!({"execute_epoch_operations":{"deposit_rate":"0","target_deposit_rate":"0.001",
                          "threshold_deposit_rate":"0.001","distributed_interest":"0"}});
    execute!(a, b, "contract5", settlement, (0, "uusd"), 17 - 4).unwrap();
    let (x, y) = execute!(a, b, "bob", message(18), (0, "uusd"), 18 - 4).unwrap();
    assert_eq!(json!(x.messages), json!(y.messages));
    let height = legacy::mock_env().block.height + 18 - 4;
    let msg = json!({"borrower_info":{"borrower":"bob","block_height":height}});
    let x = original::query(a.as_ref(), legacy::mock_env(), decode(&msg)).unwrap();
    let y = port::query(b.as_ref(), local::mock_env(), decode(&msg)).unwrap();
    let old: Value = serde_json::from_slice(&x).unwrap();
    let current: Value = serde_json::from_slice(&y).unwrap();
    for (key, v) in current.as_object().unwrap() {
        assert_eq!(&old[key], v, "{key}");
    }
    assert_eq!(old["loan_amount"], "499999");
    // The mock bank still has 2,000,000 after the loan and an equal incoming repayment.
    let (x, y) = execute!(
        a,
        b,
        "bob",
        json!({"repay_stable":{}}),
        (500000, "uusd"),
        18 - 4
    )
    .unwrap();
    assert_eq!(json!(x.messages), json!(y.messages));
    assert_eq!(json!(x.attributes), json!(y.attributes));
    assert_eq!(
        json!(y.messages)[0]["msg"]["bank"]["send"]["amount"][0]["amount"],
        "1"
    );
}

#[test]
fn gallery_reserve_contribution_and_subsidy_cap() {
    use anchor_overseer::anchor_overseer::contract as port;
    use moneymarket_overseer::contract as original;
    let gallery: Value = serde_json::from_str(include_str!("../scenario.json")).unwrap();
    let message = |step: usize| gallery["steps"][step - 1]["msg"].clone();
    for (reserve, subsidy) in [(20000u128, "4000"), (100000, "6500")] {
        let mut a = overseer_mock::mock_dependencies(&cosmwasm_std::coins(reserve, "uusd"));
        let mut b = local::mock_dependencies_with_balance(&cw15::coins(reserve, "uusd"));
        initialize!(a, b, message(5));
        execute!(a, b, "owner", message(16), (reserve, "uusd"), 16 - 5).unwrap();
        assert_eq!(
            query!(a, b, json!({"dynrate_state":{}}))["prev_yield_reserve"],
            reserve.to_string()
        );
        let set_rate = |q: &mut cw15::testing::MockQuerier, rate: &'static str| {
            q.update_wasm(move |_| {
                json_reply(json!({"exchange_rate":rate,"aterra_supply":"2000000"}))
            });
        };
        a.querier.with_epoch_state(&[(
            &"contract3".into(),
            &(Uint256::from(2000000u64), Decimal256::one()),
        )]);
        set_rate(&mut b.querier, "1");
        let baseline = json!({"update_epoch_state":{"interest_buffer":reserve.to_string(),"distributed_interest":"0"}});
        execute!(
            a,
            b,
            legacy::MOCK_CONTRACT_ADDR,
            baseline,
            (0, "uusd"),
            17 - 5
        )
        .unwrap();
        query!(a, b, json!({"epoch_state":{}}));
        a.querier.with_epoch_state(&[(
            &"contract3".into(),
            &(
                Uint256::from(2000000u64),
                Decimal256::from_ratio(100075u64, 100000u64),
            ),
        )]);
        set_rate(&mut b.querier, "1.00075");
        let (x, y) = execute!(a, b, "alice", message(21), (0, "uusd"), 21 - 5).unwrap();
        assert_eq!(json!(x.messages), json!(y.messages));
        let transfer = &json!(y.messages)[0]["msg"]["bank"]["send"];
        assert_eq!(transfer["to_address"], "contract3");
        assert_eq!(transfer["amount"][0]["amount"], subsidy);
    }
}

// Replay the gallery JSON with generated entry points and compare every metric
// to the values just recorded by the interpreter, including gaps before setup.
use anchor_custody::anchor_custody::contract as custody;
use anchor_interest_model::anchor_interest_model::contract as model;
use anchor_liquidation::anchor_liquidation::contract as liquidation;
use anchor_market::anchor_market::contract as market;
use anchor_oracle::anchor_oracle::contract as oracle;
use anchor_overseer::anchor_overseer::contract as overseer;
use cw15::{coins, Addr, Coin, Timestamp};
use cw_multi_test::{App, ContractWrapper, Executor};
use serde_json::{json, Value};
use terraswap_token::terraswap_token::contract as token;

fn read(app: &App, metric: &Value) -> Value {
    let addr = metric["address"].as_str().unwrap();
    if let Some(denom) = metric["denom"].as_str() {
        return json!(app.wrap().query_balance(addr, denom).unwrap().amount);
    }
    let Ok(mut v) = app.wrap().query_wasm_smart::<Value>(addr, &metric["query"]) else {
        return Value::Null;
    };
    if let Some(path) = metric["path"].as_str() {
        for field in path.split('.') {
            v = match field.parse::<usize>() {
                Ok(i) => v[i].clone(),
                Err(_) => v[field].clone(),
            };
        }
    }
    v
}

fn chain(s: &Value) -> App {
    let mut app = App::new(|router, _, storage| {
        for (name, coins) in s["actors"].as_object().unwrap() {
            router
                .bank
                .init_balance(storage, &Addr::unchecked(name), super::decode(coins))
                .unwrap();
        }
    });
    app.update_block(|b| {
        b.height = 1;
        b.time = Timestamp::from_seconds(1700000000);
    });
    macro_rules! register {
        ($name:ident) => {
            app.store_code(Box::new(ContractWrapper::new(
                $name::execute,
                $name::instantiate,
                $name::query,
            )))
        };
    }
    assert_eq!(register!(token), 1);
    assert_eq!(register!(model), 2);
    assert_eq!(register!(oracle), 3);
    assert_eq!(
        app.store_code(Box::new(
            ContractWrapper::new(market::execute, market::instantiate, market::query)
                .with_reply(market::reply)
        )),
        4
    );
    assert_eq!(register!(overseer), 5);
    assert_eq!(register!(liquidation), 6);
    assert_eq!(register!(custody), 7);
    app
}

fn scenario(price: u64, reserve: u64) -> Value {
    let mut s: Value = serde_json::from_str(include_str!("../scenario.json")).unwrap();
    s["steps"][19]["msg"]["feed_price"]["prices"][0][1] = json!(price.to_string());
    s["steps"][15]["funds"][0]["amount"] = json!(reserve.to_string());
    s
}

fn step(app: &mut App, i: usize, step: &Value) -> Result<(), String> {
    if i > 0 {
        app.update_block(|b| {
            b.height += 1;
            b.time = b.time.plus_seconds(step["seconds"].as_u64().unwrap_or(5))
        });
    }
    let from = Addr::unchecked(step["sender"].as_str().unwrap());
    let funds: Vec<Coin> = step.get("funds").map(super::decode).unwrap_or_default();
    if let Some(id) = step["code"].as_u64() {
        app.instantiate_contract(
            id,
            from,
            &step["msg"],
            &funds,
            step["label"].as_str().unwrap(),
            None,
        )
        .map(|_| ())
    } else {
        app.execute_contract(
            from,
            Addr::unchecked(step["address"].as_str().unwrap()),
            &step["msg"],
            &funds,
        )
        .map(|_| ())
    }
    .map_err(|e| e.root_cause().to_string())
}

#[test]
fn gallery_matches_generated_rust() {
    let cases: Value = serde_json::from_str(include_str!("../build/replay.json")).unwrap();
    assert_eq!(cases.as_array().unwrap().len(), 5);
    for case in cases.as_array().unwrap() {
        let controls = &case["controls"];
        let s = scenario(
            controls["price"].as_u64().unwrap(),
            controls["reserve"].as_u64().unwrap(),
        );
        let mut app = chain(&s);
        for (i, cmd) in s["steps"].as_array().unwrap().iter().enumerate() {
            let frame = &case["frames"][i];
            let why = format!("{controls} step {} {}", i + 1, cmd["label"]);
            assert_eq!(json!(step(&mut app, i, cmd).err()), frame["error"], "{why}");
            for (label, metric) in s["metrics"].as_object().unwrap() {
                assert_eq!(read(&app, metric), frame["values"][label], "{why} {label}");
            }
        }
    }
}

fn call(
    app: &mut App,
    sender: &str,
    address: &str,
    msg: Value,
    funds: &[Coin],
) -> Result<(), String> {
    app.execute_contract(
        Addr::unchecked(sender),
        Addr::unchecked(address),
        &msg,
        funds,
    )
    .map(|_| ())
    .map_err(|e| e.root_cause().to_string())
}
fn query(app: &App, address: &str, msg: Value) -> Value {
    app.wrap().query_wasm_smart(address, &msg).unwrap()
}

#[test]
fn failed_sale_rolls_back_then_borrower_repays_and_withdraws() {
    let mut s = scenario(8, 20000);
    s["steps"][18]["funds"][0]["amount"] = json!("100");
    let mut app = chain(&s);
    for (i, cmd) in s["steps"].as_array().unwrap()[..21].iter().enumerate() {
        step(&mut app, i, cmd).unwrap();
    }
    let bob = json!({"borrower":{"address":"bob"}});
    let collateral = json!({"collaterals":{"borrower":"bob"}});
    let bid = json!({"bid":{"collateral_token":"contract0","bidder":"bidder"}});
    let before = query(&app, "contract7", bob.clone());
    assert_eq!(
        step(&mut app, 21, &s["steps"][21]).unwrap_err(),
        "Insufficient bid balance"
    );
    assert_eq!(query(&app, "contract7", bob.clone()), before);
    assert_eq!(
        query(&app, "contract5", collateral)["collaterals"][0][1],
        "100000"
    );
    assert_eq!(query(&app, "contract6", bid)["amount"], "100");
    assert_eq!(
        query(
            &app,
            "contract0",
            json!({"balance":{"address":"contract7"}})
        )["balance"],
        "100000"
    );
    let unlock = json!({"unlock_collateral":{"collaterals":[["contract0","100000"]]}});
    assert_eq!(
        call(&mut app, "bob", "contract5", unlock.clone(), &[]).unwrap_err(),
        "Unlock exceeds limit"
    );
    assert_eq!(
        call(
            &mut app,
            "bob",
            "contract3",
            json!({"repay_stable_from_liquidation":{"borrower":"bob","prev_balance":"0"}}),
            &[]
        )
        .unwrap_err(),
        "Unauthorized"
    );
    let loan = json!({"borrower_info":{"borrower":"bob"}});
    let debt = query(&app, "contract3", loan.clone())["loan_amount"]
        .as_str()
        .unwrap()
        .parse::<u128>()
        .unwrap();
    app.send_tokens(
        Addr::unchecked("owner"),
        Addr::unchecked("bob"),
        &coins(10000, "uusd"),
    )
    .unwrap();
    call(
        &mut app,
        "bob",
        "contract3",
        json!({"repay_stable":{}}),
        &coins(510000, "uusd"),
    )
    .unwrap();
    assert_eq!(query(&app, "contract3", loan)["loan_amount"], "0");
    assert_eq!(
        app.wrap()
            .query_balance("bob", "uusd")
            .unwrap()
            .amount
            .u128(),
        510000 - debt
    );
    call(&mut app, "bob", "contract5", unlock, &[]).unwrap();
    call(
        &mut app,
        "bob",
        "contract7",
        json!({"withdraw_collateral":{}}),
        &[],
    )
    .unwrap();
    assert_eq!(query(&app, "contract7", bob)["balance"], "0");
    assert_eq!(
        query(&app, "contract0", json!({"balance":{"address":"bob"}}))["balance"],
        "100000"
    );
}

#[test]
fn stale_price_and_market_borrow_cap() {
    let mut s = scenario(8, 20000);
    s["steps"][3]["msg"]["max_borrow_factor"] = json!("0.2");
    let mut app = chain(&s);
    for (i, cmd) in s["steps"].as_array().unwrap()[..17].iter().enumerate() {
        step(&mut app, i, cmd).unwrap();
    }
    let borrow = |amt: &str| json!({"borrow_stable":{"borrow_amount":amt}});
    assert_eq!(
        call(&mut app, "bob", "contract3", borrow("600001"), &[]).unwrap_err(),
        "Borrow exceeds limit"
    );
    assert_eq!(
        call(&mut app, "bob", "contract3", borrow("400001"), &[]).unwrap_err(),
        "Max borrow factor reached"
    );
    call(&mut app, "bob", "contract3", borrow("400000"), &[]).unwrap();
    app.update_block(|b| {
        b.time = b.time.plus_seconds(91);
        b.height += 1;
    });
    let stale: Result<Value, _> = app.wrap().query_wasm_smart(
        "contract5",
        &json!({"borrow_limit":{"borrower":"bob","block_time":app.block_info().time.seconds()}}),
    );
    assert!(stale.unwrap_err().to_string().contains("Stale price"));
    assert!(call(&mut app, "bob", "contract3", borrow("1"), &[]).is_err());
    assert_eq!(
        app.wrap()
            .query_balance("bob", "uusd")
            .unwrap()
            .amount
            .u128(),
        400000
    );
}

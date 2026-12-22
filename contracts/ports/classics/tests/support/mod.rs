// Each case starts with a new bank and empty contract storage. Compare after every
// transaction, including failed calls, to detect partial writes and transfers.
use cosmwasm_std::{Addr, Coin, Empty, Timestamp};
use cw_multi_test::{App, Contract, ContractWrapper, Executor};
use serde_json::{json, Value};

pub fn token() -> Box<dyn Contract<Empty>> {
    use cw20_base::contract as cw20;
    Box::new(ContractWrapper::new(
        cw20::execute,
        cw20::instantiate,
        cw20::query,
    ))
}

fn coins(value: &Value) -> Vec<Coin> {
    serde_json::from_value(value.clone()).unwrap()
}

pub fn replay(file: &str, install: fn(&mut App)) -> Vec<App> {
    let data = std::fs::read(file).expect("Run tests/replay.ts before cargo test");
    let cases: Vec<Value> = serde_json::from_slice(&data).unwrap();
    assert!(!cases.is_empty());
    cases
        .into_iter()
        .map(|case| {
            let mut app = App::new(|router, _, storage| {
                for (actor, funds) in case["actors"].as_object().unwrap() {
                    router
                        .bank
                        .init_balance(storage, &Addr::unchecked(actor), coins(funds))
                        .unwrap();
                }
            });
            install(&mut app);
            for step in case["steps"].as_array().unwrap() {
                let block = &step["block"];
                let context = format!("{} {} at block {}", file, case["controls"], block["height"]);
                app.update_block(|b| {
                    b.height = block["height"].as_u64().unwrap();
                    b.time = Timestamp::from_seconds(block["time"].as_u64().unwrap());
                });
                let sender = Addr::unchecked(step["sender"].as_str().unwrap());
                let funds = coins(&step["funds"]);
                let mut msg = step["msg"].clone();
                let outcome = if let Some(code) = step["code"].as_u64() {
                    // The gallery token starts empty and takes a minter address. Use
                    // cw20-base in Rust with identical mint authority and zero supply.
                    if let Some(minter) = msg.as_object_mut().unwrap().remove("minter") {
                        msg["mint"] = json!({"minter":minter,"cap":null});
                        msg["initial_balances"] = json!([]);
                    }
                    app.instantiate_contract(code, sender, &msg, &funds, "fixture", None)
                        .map(|_| ())
                } else {
                    let contract = Addr::unchecked(step["address"].as_str().unwrap());
                    if step["kind"] == "send" {
                        app.send_tokens(sender, contract, &funds).map(|_| ())
                    } else {
                        app.execute_contract(sender, contract, &msg, &funds)
                            .map(|_| ())
                    }
                };
                assert_eq!(outcome.is_ok(), step["ok"], "{context} {msg} {outcome:?}");
                for account in step["accounts"].as_array().unwrap() {
                    let address = account["address"].as_str().unwrap();
                    let actual = app.wrap().query_all_balances(address).unwrap();
                    assert_eq!(actual, coins(&account["balances"]), "{context} {address}");
                }
                for check in step["checks"].as_array().unwrap() {
                    let address = check["address"].as_str().unwrap();
                    let query = &check["query"];
                    let actual = app.wrap().query_wasm_smart::<Value>(address, query);
                    assert_eq!(
                        actual.is_ok(),
                        check["ok"],
                        "{context} {address} {query} {actual:?}"
                    );
                    if let Ok(data) = actual {
                        assert_eq!(data, check["data"], "{context} {address} {query}");
                    }
                }
            }
            app
        })
        .collect()
}

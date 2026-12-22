use cosmwasm_std::{coin, Addr, Coin, Empty};
use cw_multi_test::{App, Contract, ContractWrapper, Executor};
use serde_json::{json, Value};

fn check(name: &str, contract: Box<dyn Contract<Empty>>, test: Value) {
    let mut app = App::new(|router, _, storage| {
        for account in ["alice", "bob", "admin"] {
            router
                .bank
                .init_balance(
                    storage,
                    &Addr::unchecked(account),
                    vec![coin(100, "uatom"), coin(50, "uosmo")],
                )
                .unwrap();
        }
    });
    app.update_block(|b| b.height = 1);
    let id = app.store_code(contract);
    let creator = Addr::unchecked("alice");
    let init: Vec<Coin> = serde_json::from_value(test["funds"].clone()).unwrap();
    let mut addr = app
        .instantiate_contract(id, creator.clone(), &test["init"], &init, name, None)
        .unwrap();
    if test["suggest"].is_null() {
        for msg in test["execute"].as_array().unwrap() {
            let funds: Vec<Coin> = serde_json::from_value(msg["funds"].clone()).unwrap();
            let result = app
                .execute_contract(
                    Addr::unchecked(msg["sender"].as_str().unwrap()),
                    addr.clone(),
                    &msg["msg"],
                    &funds,
                )
                .unwrap();
            if let Some(attr) = test["trace"].as_str() {
                assert!(result
                    .events
                    .iter()
                    .flat_map(|e| &e.attributes)
                    .any(|a| format!("{}={}", a.key, a.value) == attr));
            }
        }
    }
    let query = test["query"].as_object().unwrap().keys().next().unwrap();
    let default_call = format!("query/{query}");
    let mut steps = vec![json!({"expected":test["expected"]})];
    if let Some(then) = test["then"].as_array() {
        steps.extend_from_slice(then);
    }
    for step in steps {
        let (kind, handler) = step["call"]
            .as_str()
            .unwrap_or(&default_call)
            .split_once('/')
            .unwrap();
        let args = step.get("args").cloned().unwrap_or_else(|| {
            if kind == "query" {
                test["query"][query].clone()
            } else {
                json!({})
            }
        });
        let msg = json!({handler:args});
        let sender = Addr::unchecked(step["sender"].as_str().unwrap_or("alice"));
        let funds: Vec<Coin> =
            serde_json::from_value(step.get("funds").cloned().unwrap_or_else(|| json!([])))
                .unwrap();
        let err = step["error"].is_string();
        match kind {
            "instantiate" => {
                addr = app
                    .instantiate_contract(id, sender, &args, &funds, name, None)
                    .unwrap();
            }
            "exec" => {
                let tx = app.execute_contract(sender, addr.clone(), &msg, &funds);
                assert_eq!(tx.is_err(), err, "{name} {step} {tx:?}");
            }
            "query" => {
                let value = app.wrap().query_wasm_smart::<Value>(addr.clone(), &msg);
                assert_eq!(value.is_err(), err, "{name} {step} {value:?}");
                if !err {
                    assert_eq!(value.unwrap(), step["expected"], "{name} {step}");
                }
            }
            _ => panic!(),
        }
    }
}

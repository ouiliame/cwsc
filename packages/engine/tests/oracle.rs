// Compiled as an example of packages/compiler/tests/behavior in an isolated copy. Keep Rust
// in charge of dispatch, serialization, storage and the bank.
use cosmwasm_std::{coin, to_json_binary, Addr, Coin, Empty, WasmMsg};
use cw_multi_test::{App, Contract, ContractWrapper, Executor};
use serde_json::{json, Value};
use std::io::{self, BufRead};

fn wrapper(contract: &str) -> Box<dyn Contract<Empty>> {
    macro_rules! wrap {
        ($name:ident) => {{
            use $name::$name::contract::*;
            Box::new(ContractWrapper::new(execute, instantiate, query))
        }};
    }
    match contract {
        "counter" => wrap!(counter),
        "atomic-swap" => wrap!(atomic_swap),
        "cw20-token" => wrap!(cw20_token),
        "cw721-nft" => wrap!(cw721_nft),
        _ => panic!("unknown fixture"),
    }
}

fn state(app: &App, addr: &Addr) -> Value {
    let mut out = json!({});
    for (k, v) in app.dump_wasm_raw(addr) {
        let value: Value = serde_json::from_slice(&v).unwrap();
        // cw-storage-plus prefixes a map key with the byte length of
        // its namespace in big endian. These fixtures use UTF-8 keys.
        if k[0] == 0 {
            let split = 2 + usize::from(u16::from_be_bytes([k[0], k[1]]));
            let name = std::str::from_utf8(&k[2..split]).unwrap();
            let key = std::str::from_utf8(&k[split..]).unwrap();
            out[name][key] = value;
        } else {
            out[std::str::from_utf8(&k).unwrap()] = value;
        }
    }
    out
}

fn main() {
    for line in io::stdin().lock().lines() {
        let input: Value = serde_json::from_str(&line.unwrap()).unwrap();
        let mut app = App::new(|router, _, storage| {
            router
                .bank
                .init_balance(
                    storage,
                    &Addr::unchecked("alice"),
                    vec![coin(100, "uatom"), coin(50, "uosmo")],
                )
                .unwrap();
        });
        let code_id = app.store_code(wrapper(input["fixture"].as_str().unwrap()));
        let addr = Addr::unchecked("contract0");
        for op in input["ops"].as_array().unwrap() {
            let msg = &op["msg"];
            let sender = Addr::unchecked(op["sender"].as_str().unwrap());
            let funds: Vec<Coin> = serde_json::from_value(op["funds"].clone()).unwrap();
            let mut result = json!({"events":[],"data":null,"error":null});
            if op["kind"] == "query" {
                match app.wrap().query_wasm_smart::<Value>(&addr, msg) {
                    Ok(data) => result["data"] = data,
                    Err(e) => {
                        let text = e.to_string();
                        let root = text
                            .strip_prefix("Generic error: Querier contract error: ")
                            .unwrap_or(&text);
                        result["error"] = json!(root);
                    }
                }
            } else {
                let init = op["kind"] == "instantiate";
                let res = if init {
                    app.execute(
                        sender,
                        WasmMsg::Instantiate {
                            admin: None,
                            code_id,
                            msg: to_json_binary(msg).unwrap(),
                            funds,
                            label: "fixture".to_owned(),
                        }
                        .into(),
                    )
                } else {
                    app.execute_contract(sender, addr.clone(), msg, &funds)
                };
                match res {
                    Ok(receipt) => {
                        result["events"] = json!(receipt.events);
                        if init {
                            // Protobuf field 1 is the address. There is no
                            // field 2 (contract data) in these initializers.
                            assert_eq!(receipt.data.unwrap().as_slice(), b"\x0a\x09contract0");
                        } else {
                            result["data"] = json!(receipt.data);
                        }
                    }
                    Err(e) => result["error"] = json!(e.root_cause().to_string()),
                }
            }
            result["state"] = state(&app, &addr);
            for who in ["owner", "alice", "bob", addr.as_str()] {
                result["bank"][who] = json!(app.wrap().query_all_balances(who).unwrap());
            }
            println!("{}", result);
        }
    }
}

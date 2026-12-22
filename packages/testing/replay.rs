// Compiled with a dispatch table for the contracts in this run. Every input
// starts a new App, including every candidate considered during shrinking.
use cosmwasm_std::{to_json_binary, Addr, Binary, Coin, Empty, Timestamp, WasmMsg};
use cw_multi_test::{App, Contract, ContractWrapper, Executor};
use serde_json::{json, Value};

// CWSC_WRAPPERS

fn main() {
    let input: Value = serde_json::from_reader(std::io::stdin()).unwrap();
    let mut app = App::new(|router, _, storage| {
        for (who, coins) in input["accounts"].as_object().unwrap() {
            router
                .bank
                .init_balance(
                    storage,
                    &Addr::unchecked(who),
                    serde_json::from_value(coins.clone()).unwrap(),
                )
                .unwrap();
        }
    });
    let code_id = app.store_code(wrapper(input["index"].as_u64().unwrap()));
    let mut addr = Addr::unchecked("contract0");
    for op in input["calls"].as_array().unwrap() {
        let block = &op["block"];
        app.update_block(|b| {
            b.height = block["height"].as_u64().unwrap();
            b.time = Timestamp::from_seconds(block["time"].as_u64().unwrap());
            b.chain_id = block["chainId"].as_str().unwrap().into();
        });
        let msg = &op["msg"];
        let mut result = json!({"data":null,"events":[],"error":null});
        if op["kind"] == "query" {
            match app.wrap().query_wasm_smart::<Value>(&addr, msg) {
                Ok(value) => result["data"] = value,
                Err(e) => {
                    let text = e.to_string();
                    result["error"] = json!(text
                        .strip_prefix("Generic error: Querier contract error: ")
                        .unwrap_or(&text));
                }
            }
        } else {
            let sender = Addr::unchecked(op["sender"].as_str().unwrap());
            let funds: Vec<Coin> = serde_json::from_value(op["funds"].clone()).unwrap();
            let init = op["kind"] == "instantiate";
            let tx = if init {
                app.execute(
                    sender,
                    WasmMsg::Instantiate {
                        admin: None,
                        code_id,
                        funds,
                        label: "test".to_owned(),
                        msg: to_json_binary(msg).unwrap(),
                    }
                    .into(),
                )
            } else {
                app.execute_contract(sender, addr.clone(), msg, &funds)
            };
            match tx {
                Ok(out) => {
                    result["events"] = json!(out.events);
                    result["data"] = if init {
                        let reply =
                            cw_utils::parse_instantiate_response_data(out.data.unwrap().as_slice())
                                .unwrap();
                        addr = Addr::unchecked(reply.contract_address);
                        json!(reply.data)
                    } else {
                        json!(out.data)
                    };
                }
                Err(e) => result["error"] = json!(e.root_cause().to_string()),
            }
        }
        let mut bank = json!({});
        for who in op["addresses"].as_array().unwrap() {
            let name = who.as_str().unwrap();
            bank[name] = json!(app.wrap().query_all_balances(name).unwrap());
        }
        let storage: Vec<_> = app
            .dump_wasm_raw(&addr)
            .into_iter()
            .map(|(key, value)| {
                (
                    Binary::from(key),
                    serde_json::from_slice::<Value>(&value).unwrap(),
                )
            })
            .collect();
        println!("{}", json!({"result":result,"bank":bank,"storage":storage}));
    }
}

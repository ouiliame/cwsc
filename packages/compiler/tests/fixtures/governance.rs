use cosmwasm_std::{coins, Addr, Coin, Timestamp};
use cw_multi_test::{App, ContractWrapper, Executor};
use governance::governance::contract::*;
use serde_json::{json, Value};
use std::io::{self, BufRead};

fn main() {
    let owner = Addr::unchecked("owner");
    let mut app = App::new(|router, _, storage| {
        router
            .bank
            .init_balance(storage, &owner, coins(101, "utest"))
            .unwrap();
    });
    app.update_block(|b| {
        b.height = 1;
        b.time = Timestamp::from_seconds(1700000000);
    });
    let code = ContractWrapper::new(execute, instantiate, query)
        .with_reply(reply)
        .with_migrate(migrate);
    let id = app.store_code(Box::new(code));
    let addr = app
        .instantiate_contract(
            id,
            owner.clone(),
            &json!({}),
            &[],
            "dao",
            Some(owner.to_string()),
        )
        .unwrap();
    // token setup
    for line in io::stdin().lock().lines() {
        let (kind, msg, funds): (String, Value, Vec<Coin>) =
            serde_json::from_str(&line.unwrap()).unwrap();
        let out = match kind.as_str() {
            "query" => app.wrap().query_wasm_smart::<Value>(&addr, &msg).ok(),
            actor if actor.starts_with("as/") => app
                .execute_contract(Addr::unchecked(&actor[3..]), addr.clone(), &msg, &funds)
                .ok()
                .map(|_| Value::Null),
            "token" => app
                .execute_contract(owner.clone(), Addr::unchecked("contract1"), &msg, &funds)
                .ok()
                .map(|_| Value::Null),
            "execute" => app
                .execute_contract(owner.clone(), addr.clone(), &msg, &funds)
                .ok()
                .map(|_| Value::Null),
            "migrate" => app
                .migrate_contract(owner.clone(), addr.clone(), &msg, id)
                .ok()
                .map(|_| Value::Null),
            "raw" => {
                let key = msg.as_str().unwrap().as_bytes();
                let bytes = app.wrap().query_wasm_raw(&addr, key).unwrap();
                Some(json!(bytes.map(|b| String::from_utf8(b).unwrap())))
            }
            "admin" => app
                .wrap()
                .query_wasm_contract_info(msg.as_str().unwrap())
                .ok()
                .map(|info| json!(info.admin)),
            "advance" => {
                app.update_block(|b| {
                    b.height += 1;
                    b.time = b.time.plus_seconds(5);
                });
                Some(Value::Null)
            }
            _ => panic!("unknown operation"),
        };
        println!("{}", out.unwrap_or(json!({"failed":true})));
    }
}

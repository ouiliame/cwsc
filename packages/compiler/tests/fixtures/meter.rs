// This driver runs in the freshly generated crate. The TypeScript test feeds
// the same JSON operations to the interpreter and compares the responses.
use cosmwasm_std::{
    testing::{mock_dependencies, mock_env},
    Addr, Storage,
};
use cw20_meter::cw20_meter::{contract::*, msg::QueryMsg};
use cw_multi_test::{App, ContractWrapper, Executor};
use serde_json::{json, Value};
use std::io::{self, BufRead};

fn main() {
    let mut deps = mock_dependencies();
    deps.storage.set(b"count", b"malformed");
    assert!(query(deps.as_ref(), mock_env(), QueryMsg::Count {}).is_err());

    let mut app = App::default();
    let code = ContractWrapper::new(execute, instantiate, query)
        .with_reply(reply)
        .with_migrate(migrate);
    let id = app.store_code(Box::new(code));
    let sender = Addr::unchecked("owner");
    let addr = app
        .instantiate_contract(
            id,
            sender.clone(),
            &json!({}),
            &[],
            "meter",
            Some(sender.to_string()),
        )
        .unwrap();
    let child = app
        .instantiate_contract(
            id,
            sender.clone(),
            &json!({}),
            &[],
            "child",
            Some(addr.to_string()),
        )
        .unwrap();
    for line in io::stdin().lock().lines() {
        let (kind, msg): (String, Value) = serde_json::from_str(&line.unwrap()).unwrap();
        let result: Value = match kind.as_str() {
            "query" => app.wrap().query_wasm_smart(&addr, &msg).unwrap(),
            "child" => app.wrap().query_wasm_smart(&child, &msg).unwrap(),
            "execute" => match app.execute_contract(sender.clone(), addr.clone(), &msg, &[]) {
                Ok(_) => Value::Null,
                Err(err) => json!({"error": err.root_cause().to_string()}),
            },
            "migrate" => {
                app.migrate_contract(sender.clone(), addr.clone(), &msg, id)
                    .unwrap();
                Value::Null
            }
            _ => panic!("unknown operation"),
        };
        println!("{result}");
    }
    assert!(query(
        mock_dependencies().as_ref(),
        mock_env(),
        QueryMsg::Required {}
    )
    .is_err());
}

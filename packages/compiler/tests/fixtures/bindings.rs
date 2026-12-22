use adapter::adapter::contract::*;
use cosmwasm_std::{
    from_json,
    testing::{mock_env, mock_info, MockApi, MockQuerier, MockStorage},
    to_json_binary, ContractResult, OwnedDeps, SystemResult,
};
use serde_json::{json, Value};
use std::io::{self, BufRead};
use std::marker::PhantomData;

fn main() {
    let mut lines = io::stdin().lock().lines();
    let bindings: Vec<(Value, Value)> =
        serde_json::from_str(&lines.next().unwrap().unwrap()).unwrap();
    let querier = MockQuerier::<Request>::new(&[]).with_custom_handler(move |request| {
        let key = json!(request);
        let (_, output) = bindings
            .iter()
            .find(|(k, _)| *k == key)
            .expect("Unexpected custom request");
        SystemResult::Ok(ContractResult::Ok(to_json_binary(output).unwrap()))
    });
    let mut deps = OwnedDeps {
        storage: MockStorage::new(),
        api: MockApi::default(),
        querier,
        custom_query_type: PhantomData,
    };
    let mut env = mock_env();
    env.contract.address = cosmwasm_std::Addr::unchecked("contract0");
    let owner = mock_info("owner", &[]);
    instantiate(
        deps.as_mut(),
        env.clone(),
        owner.clone(),
        from_json(b"{}").unwrap(),
    )
    .unwrap();
    for line in lines {
        let (kind, msg): (String, Value) = serde_json::from_str(&line.unwrap()).unwrap();
        let bytes = to_json_binary(&msg).unwrap();
        // host callback
        let value = if kind == "query" {
            from_json::<Value>(
                query(deps.as_ref(), env.clone(), from_json(bytes).unwrap()).unwrap(),
            )
            .unwrap()
        } else {
            match execute(
                deps.as_mut(),
                env.clone(),
                owner.clone(),
                from_json(bytes).unwrap(),
            ) {
                Ok(result) => json!(result.messages.first().map(|message| &message.msg)),
                Err(_) => json!("failed"),
            }
        };
        println!("{}", value);
    }
}

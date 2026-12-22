use cosmwasm_std::{
    from_json,
    testing::{mock_env, mock_info, MockApi, MockQuerier, MockStorage},
    to_json_binary, ContractResult, OwnedDeps, SystemResult,
};
use serde_json::{json, Value};
use std::marker::PhantomData;
use ticket_denom::ticket_denom::{contract::*, types::TerraQuery};

#[test]
fn token_factory_envelopes() {
    let env = mock_env();
    let alice = mock_info("alice", &[]);
    let querier = MockQuerier::<TerraQuery>::new(&[]).with_custom_handler(|q| {
        assert_eq!(
            json!(q),
            json!({"token":{"full_denom":{"creator_addr":"cosmos2contract","subdenom":"ticket"}}})
        );
        SystemResult::Ok(ContractResult::Ok(
            to_json_binary(&json!({"denom":"factory/cosmos2contract/ticket"})).unwrap(),
        ))
    });
    let mut deps = OwnedDeps {
        storage: MockStorage::new(),
        api: MockApi::default(),
        querier,
        custom_query_type: PhantomData,
    };
    instantiate(
        deps.as_mut(),
        env.clone(),
        alice.clone(),
        from_json(b"{}").unwrap(),
    )
    .unwrap();
    let request = || from_json(br#"{"register":{}}"#).unwrap();
    assert!(execute(deps.as_mut(), env.clone(), mock_info("bob", &[]), request()).is_err());
    let tx = execute(deps.as_mut(), env.clone(), alice.clone(), request()).unwrap();
    assert_eq!(tx.messages.len(), 1);
    assert_eq!(
        json!(tx.messages[0].msg),
        json!({"custom":{"token":{"create_denom":{"subdenom":"ticket"}}}})
    );
    assert!(execute(deps.as_mut(), env.clone(), alice, request()).is_err());
    let name = query(
        deps.as_ref(),
        env,
        from_json(br#"{"denomination":{}}"#).unwrap(),
    )
    .unwrap();
    assert_eq!(
        from_json::<Value>(name).unwrap(),
        json!({"denom":"factory/cosmos2contract/ticket"})
    );
}

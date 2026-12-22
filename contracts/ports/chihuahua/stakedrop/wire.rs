use cosmwasm_std::{
    from_json,
    testing::{mock_dependencies, mock_env, mock_info},
    to_json_binary,
};
use stakedrop::stakedrop::contract::{execute, instantiate};

#[test]
fn stakedrop_request() {
    let mut deps = mock_dependencies();
    let env = mock_env();
    let alice = mock_info("alice", &[]);
    let init = from_json(br#"{"denom":"factory/contract0/ink"}"#).unwrap();
    instantiate(deps.as_mut(), env.clone(), alice.clone(), init).unwrap();
    let request = || {
        from_json(br#"{"schedule":{"amount":"800","start_block":13000,"end_block":13080}}"#)
            .unwrap()
    };
    assert!(execute(deps.as_mut(), env.clone(), mock_info("bob", &[]), request()).is_err());
    let response = execute(deps.as_mut(), env.clone(), alice.clone(), request()).unwrap();
    assert_eq!(response.messages.len(), 1);
    assert_eq!(to_json_binary(&response.messages[0].msg).unwrap().as_slice(),
        br#"{"custom":{"create_stakedrop":{"denom":"factory/contract0/ink","amount":"800","start_block":13000,"end_block":13080}}}"#);
    assert!(execute(deps.as_mut(), env, alice, request()).is_err());
}

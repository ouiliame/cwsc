use cosmwasm_std::{
    from_json,
    testing::{mock_dependencies, mock_env, mock_info},
    Addr, CosmosMsg,
};
use stake_lock::stake_lock::contract::{execute, instantiate, query};

#[test]
fn signer_is_the_contract() {
    let mut deps = mock_dependencies();
    let mut env = mock_env();
    env.contract.address = Addr::unchecked("contract0");
    let owner = mock_info("alice", &[]);
    instantiate(
        deps.as_mut(),
        env.clone(),
        owner.clone(),
        from_json(b"{}").unwrap(),
    )
    .unwrap();
    let request = || from_json(br#"{"disable_tokenization":{}}"#).unwrap();
    assert!(execute(deps.as_mut(), env.clone(), mock_info("bob", &[]), request()).is_err());
    let result = execute(deps.as_mut(), env.clone(), owner.clone(), request()).unwrap();
    assert_eq!(result.messages.len(), 1);
    assert_eq!(
        result.messages[0].msg,
        CosmosMsg::Stargate {
            type_url: "/gaia.liquid.v1beta1.MsgDisableTokenizeShares".into(),
            value: b"\x0a\x09contract0".as_slice().into()
        }
    );
    assert!(execute(deps.as_mut(), env.clone(), owner, request()).is_err());
    let response = query(
        deps.as_ref(),
        env,
        from_json(br#"{"requested":{}}"#).unwrap(),
    )
    .unwrap();
    assert!(from_json::<bool>(response).unwrap());
}

use cosmwasm_std::{
    coins, from_json,
    testing::{mock_dependencies, mock_env, mock_info},
    Addr, CosmosMsg,
};
use platform_send::platform_send::contract::{execute, instantiate, query};
#[test]
fn platform_coin() {
    let mut deps = mock_dependencies();
    let mut env = mock_env();
    env.contract.address = Addr::unchecked("contract0");
    let msg = from_json(br#"{"recipient":"bob","denom":"uaaa"}"#).unwrap();
    instantiate(deps.as_mut(), env.clone(), mock_info("alice", &[]), msg).unwrap();
    let forward = || from_json(br#"{"forward":{}}"#).unwrap();
    let wrong = mock_info("alice", &coins(250, "ubbb"));
    assert!(execute(deps.as_mut(), env.clone(), wrong, forward()).is_err());
    let res = execute(
        deps.as_mut(),
        env.clone(),
        mock_info("alice", &coins(250, "uaaa")),
        forward(),
    )
    .unwrap();
    assert_eq!(res.messages.len(), 1);
    assert_eq!(
        res.messages[0].msg,
        CosmosMsg::Stargate {
            type_url: "/xion.v1.MsgSend".into(),
            value: b"\x0a\x09contract0\x12\x03bob\x1a\x0b\x0a\x04uaaa\x12\x03250"
                .as_slice()
                .into()
        }
    );
    let amount = query(
        deps.as_ref(),
        env,
        from_json(br#"{"submitted":{}}"#).unwrap(),
    )
    .unwrap();
    assert_eq!(amount.as_slice(), br#""250""#);
}

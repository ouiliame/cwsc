use cosmwasm_std::{
    from_json,
    testing::{mock_env, mock_info, MockApi, MockQuerier, MockStorage},
    to_json_binary, Binary, ContractResult, OwnedDeps, SystemResult,
};
use participation::participation::{
    contract::{execute, instantiate},
    types::JunoQuery,
};
use std::marker::PhantomData;

#[test]
fn snapshot_and_mint() {
    let mut deps = OwnedDeps {
        storage: MockStorage::new(),
        api: MockApi::default(),
        querier: MockQuerier::<JunoQuery>::new(&[]).with_custom_handler(|query| {
            let response: &[u8] = match to_json_binary(query).unwrap().as_slice() {
                br#"{"voting_power_at":{"address":"alice","height":40}}"# => br#"{"power":"7"}"#,
                br#"{"voting_power_at":{"address":"bob","height":40}}"# => br#"{"power":"0"}"#,
                br#"{"full_denom":{"creator_addr":"contract0","subdenom":"participation"}}"# => {
                    br#"{"denom":"factory/contract0/participation"}"#
                }
                _ => panic!("Unexpected Juno request"),
            };
            SystemResult::Ok(ContractResult::Ok(Binary::from(response)))
        }),
        custom_query_type: PhantomData,
    };
    let mut env = mock_env();
    env.contract.address = cosmwasm_std::Addr::unchecked("contract0");
    env.block.height = 42;
    let admin = mock_info("admin", &[]);
    assert!(instantiate(
        deps.as_mut(),
        env.clone(),
        admin.clone(),
        from_json(br#"{"height":42}"#).unwrap()
    )
    .is_err());
    let init = instantiate(
        deps.as_mut(),
        env.clone(),
        admin,
        from_json(br#"{"height":40}"#).unwrap(),
    )
    .unwrap();
    assert_eq!(
        to_json_binary(&init.messages[0].msg).unwrap().as_slice(),
        br#"{"custom":{"create_denom":{"subdenom":"participation"}}}"#
    );
    let claim = || from_json(br#"{"claim":{}}"#).unwrap();
    assert!(execute(deps.as_mut(), env.clone(), mock_info("bob", &[]), claim()).is_err());
    let alice = mock_info("alice", &[]);
    let res = execute(deps.as_mut(), env.clone(), alice.clone(), claim()).unwrap();
    assert_eq!(to_json_binary(&res.messages[0].msg).unwrap().as_slice(),
        br#"{"custom":{"mint_tokens":{"denom":"factory/contract0/participation","amount":"1","mint_to_address":"alice"}}}"#);
    assert!(execute(deps.as_mut(), env, alice, claim()).is_err());
}

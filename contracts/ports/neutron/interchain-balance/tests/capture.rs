// Copyright Neutron. Apache-2.0. Capture the two balance cases using the
// upstream contract, message types and protobuf fixture builders.
#[test]
fn test_query_balance_wire() {
    use cosmwasm_std::{to_json_vec, CosmosMsg};
    use neutron_std::types::neutron::interchainqueries::MsgRegisterInterchainQueryResponse;
    let env = mock_env();
    let addr = "osmo1yz54ncxj9csp7un3xled03q6thrrhy9cztkfzs";
    let mut rows = Vec::new();
    for count in 1..=2 {
        let mut deps = dependencies(&[]);
        let coins = vec![
            Coin::new(8278104u128, "uosmo"),
            Coin::new(1234567u128, "uatom"),
        ];
        let msg = ExecuteMsg::RegisterBalancesQuery {
            connection_id: "connection".into(),
            update_period: 10,
            addr: addr.into(),
            denoms: coins[..count].iter().map(|c| c.denom.clone()).collect(),
        };
        let response = execute(
            deps.as_mut(),
            env.clone(),
            message_info(&Addr::unchecked(""), &[]),
            msg.clone(),
        )
        .unwrap();
        let CosmosMsg::Any(registration) = &response.messages[0].msg else {
            panic!()
        };
        let meta = build_registered_query_response(1, QueryParam::Keys(vec![]), QueryType::KV, 987);
        let values = build_interchain_query_balances_response(
            Addr::unchecked(addr),
            coins[..count].to_vec(),
        );
        deps.querier.add_registered_queries(1, meta.clone());
        deps.querier.add_query_response(1, values.clone());
        let query_msg = QueryMsg::Balance { query_id: 1 };
        let data = query(deps.as_ref(), env.clone(), query_msg.clone()).unwrap();
        let reply = Binary::from(MsgRegisterInterchainQueryResponse { id: 1 }.encode_to_vec());
        rows.push((
            msg,
            registration.clone(),
            meta,
            values,
            query_msg,
            data,
            reply,
        ));
    }
    let destination = std::env::var("BALANCE_FIXTURES").unwrap();
    std::fs::write(
        destination,
        to_json_vec(&(env.contract.address, rows)).unwrap(),
    )
    .unwrap();
}

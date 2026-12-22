// Copyright Neutron. Apache-2.0. Replay the original balance test fixtures.
use balance_query::balance_query::{msg::*, state::SUBMITTED};
use cosmwasm_std::{
    testing::{mock_env, mock_info, MockApi, MockStorage},
    *,
};
use neutron_balance::*;
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
struct Registration {
    type_url: String,
    value: Binary,
}
type Row = (Value, Registration, Binary, Binary, Value, Binary, Binary);
struct Host {
    registered: Binary,
    result: Binary,
}
impl Querier for Host {
    fn raw_query(&self, request: &[u8]) -> QuerierResult {
        let req: Value = from_json(request).unwrap();
        let grpc = &req["grpc"];
        assert_eq!(grpc["data"], "CAE="); // field 1, query ID 1
        let bytes = match grpc["path"].as_str().unwrap() {
            "/neutron.interchainqueries.Query/RegisteredQuery" => &self.registered,
            "/neutron.interchainqueries.Query/QueryResult" => &self.result,
            _ => panic!("Unexpected query"),
        };
        SystemResult::Ok(ContractResult::Ok(bytes.clone()))
    }
}

fn check(count: usize) {
    let (sender, rows): (String, Vec<Row>) =
        from_json(include_bytes!("../build/fixtures.json")).unwrap();
    assert_eq!(rows.len(), 2);
    let (msg, registration, registered, result, request, expected, reply_data) =
        rows.into_iter().nth(count - 1).unwrap();
    let mut deps = OwnedDeps {
        api: MockApi::default(),
        storage: MockStorage::default(),
        querier: Host { registered, result },
        custom_query_type: std::marker::PhantomData::<Empty>,
    };
    let mut env = mock_env();
    env.contract.address = Addr::unchecked(sender);
    let info = mock_info("sender", &[]);
    instantiate(
        deps.as_mut(),
        env.clone(),
        info.clone(),
        from_json(b"{}").unwrap(),
    )
    .unwrap();
    let call: ExecuteMsg = from_json(msg.to_string()).unwrap();
    assert_eq!(serde_json::to_value(&call).unwrap(), msg);
    let response = execute(deps.as_mut(), env.clone(), info, call).unwrap();
    let sub = &response.messages[0];
    assert_eq!(sub.reply_on, ReplyOn::Success);
    assert_eq!(
        sub.msg,
        CosmosMsg::Stargate {
            type_url: registration.type_url,
            value: registration.value
        }
    );
    let ask = || from_json::<QueryMsg>(request.to_string()).unwrap();
    assert!(query(deps.as_ref(), env.clone(), ask()).is_err());
    reply(
        deps.as_mut(),
        env.clone(),
        Reply {
            id: sub.id,
            result: SubMsgResult::Ok(SubMsgResponse {
                events: vec![],
                data: Some(reply_data),
            }),
        },
    )
    .unwrap();
    assert_eq!(query(deps.as_ref(), env.clone(), ask()).unwrap(), expected);
    let callback =
        |id| from_json::<SudoMsg>(json!({"kv_query_result":{"query_id":id}}).to_string()).unwrap();
    sudo(deps.as_mut(), env.clone(), callback(1)).unwrap();
    assert!(sudo(deps.as_mut(), env.clone(), callback(2)).is_err());
    assert_eq!(SUBMITTED.load(&deps.storage, 1).unwrap(), 987);
    assert!(!SUBMITTED.has(&deps.storage, 2));
    assert_eq!(query(deps.as_ref(), env.clone(), ask()).unwrap(), expected);
    // A correct query ID must not make another account's key acceptable.
    let mut bad = deps.querier.result.to_vec();
    let key = balance_query::balance_query::state::TRACKED
        .load(&deps.storage, 1)
        .unwrap()
        .keys[0]
        .clone();
    let offset = bad
        .windows(key.len())
        .position(|v| v == key.as_slice())
        .unwrap();
    bad[offset + 2] ^= 1;
    deps.querier.result = bad.into();
    assert!(query(deps.as_ref(), env, ask()).is_err());
}
#[test]
fn test_query_balance() {
    check(1);
}
#[test]
fn test_query_balances() {
    check(2);
}

#[test]
fn delivery_heights() {
    use report_monitor::report_monitor::{contract, types::NeutronQuery};
    let mut deps = OwnedDeps {
        api: MockApi::default(),
        storage: MockStorage::default(),
        querier: testing::MockQuerier::<NeutronQuery>::new(&[]),
        custom_query_type: std::marker::PhantomData,
    };
    let mut env = mock_env();
    contract::instantiate(
        deps.as_mut(),
        env.clone(),
        mock_info("operator", &[]),
        from_json(b"{}").unwrap(),
    )
    .unwrap();
    for id in [1, 2] {
        env.block.height = 200 + id;
        contract::sudo(
            deps.as_mut(),
            env.clone(),
            from_json(json!({"kv_query_result":{"query_id":id}}).to_string()).unwrap(),
        )
        .unwrap();
    }
    for (id, expected) in [(1, 201), (2, 202), (3, 0)] {
        let msg = from_json(json!({"last_delivery":{"query_id":id}}).to_string()).unwrap();
        let data = contract::query(deps.as_ref(), env.clone(), msg).unwrap();
        assert_eq!(from_json::<u64>(data).unwrap(), expected);
    }
}

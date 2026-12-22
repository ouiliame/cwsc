// Shared runner compiled once with the original 2.x API and once with the 1.5 port.
use cosmwasm_std::{
    from_json,
    testing::{mock_env, MockApi, MockStorage},
    Addr, Binary, ContractResult, CustomQuery, DepsMut, MessageInfo, Querier, QuerierResult,
    QuerierWrapper, SystemResult,
};
use proto::{
    cosmos::{
        authz::v1beta1::{Grant, QueryGrantsRequest, QueryGrantsResponse},
        feegrant::v1beta1::{AllowedMsgAllowance, BasicAllowance, PeriodicAllowance},
    },
    prost::Message,
    xion::v1::{AuthzAllowance, ContractsAllowance, MultiAnyAllowance},
    Any,
};
use serde_json::{json, Value};

#[derive(Default)]
struct MockGrpc {
    existing: bool,
}
impl Querier for MockGrpc {
    fn raw_query(&self, bytes: &[u8]) -> QuerierResult {
        let query: Value = serde_json::from_slice(bytes).unwrap();
        let msg = &query["grpc"];
        let data: Binary = serde_json::from_value(msg["data"].clone()).unwrap();
        println!("{}", query);
        let reply = match msg["path"].as_str().unwrap() {
            "/cosmos.authz.v1beta1.Query/Grants" => {
                let req = QueryGrantsRequest::decode(data.as_slice()).unwrap();
                let grants = if req.msg_type_url == "/send" {
                    vec![Grant {
                        authorization: Some(Any {
                            type_url: "/demo".into(),
                            value: vec![1],
                        }),
                        expiration: None,
                    }]
                } else {
                    vec![]
                };
                QueryGrantsResponse {
                    grants,
                    pagination: None,
                }
                .encode_to_vec()
            }
            "/cosmos.feegrant.v1beta1.Query/Allowance" if self.existing => vec![10, 0],
            "/cosmos.feegrant.v1beta1.Query/Allowance" => vec![],
            path => panic!("Unexpected request {path}"),
        };
        SystemResult::Ok(ContractResult::Ok(reply.into()))
    }
}

#[derive(Default)]
struct Lab {
    storage: MockStorage,
    api: MockApi,
    mock: MockGrpc,
}
impl Lab {
    fn deps<C: CustomQuery>(&mut self) -> DepsMut<'_, C> {
        DepsMut {
            storage: &mut self.storage,
            api: &self.api,
            querier: QuerierWrapper::new(&self.mock),
        }
    }
}
fn any(name: &str, value: impl Message) -> Any {
    Any {
        type_url: name.into(),
        value: value.encode_to_vec(),
    }
}
fn envelope(value: &Any) -> Value {
    json!({"type_url":value.type_url,"value":Binary::from(value.value.clone())})
}

fn main() {
    let mut lab = Lab::default();
    let mut env = mock_env();
    env.contract.address = Addr::unchecked("contract0");
    let alice = lab.api.addr_make("alice");
    let bob = lab.api.addr_make("bob");
    let info = |sender: &Addr| MessageInfo {
        sender: sender.clone(),
        funds: vec![],
    };
    let params = json!({"redirect_url":"https://example.org/","icon_url":"https://example.org/a.svg","metadata":"{}"});
    let grant = json!({"description":"transfer","authorization":{"type_url":"/demo","value":"AQ=="},"optional":false});
    let fee = json!({"description":"disabled","allowance":null,"expiration":null});
    let init = json!({"admin":alice,"type_urls":["/send"],"grant_configs":[grant],"fee_config":fee,"params":params});
    for field in ["admin", "type_urls", "params"] {
        let mut bad = init.clone();
        match field {
            "admin" => bad[field] = Value::Null,
            "params" => bad[field]["metadata"] = json!("{"),
            _ => bad[field] = json!([]),
        }
        assert!(instantiate(
            Lab::default().deps(),
            env.clone(),
            info(&alice),
            from_json(bad.to_string()).unwrap()
        )
        .is_err());
    }
    instantiate(
        lab.deps(),
        env.clone(),
        info(&alice),
        from_json(init.to_string()).unwrap(),
    )
    .unwrap();
    macro_rules! exec {
        ($sender:expr,$msg:expr,$ok:expr) => {{
            let input = $msg;
            let outcome = execute(
                lab.deps(),
                env.clone(),
                info(&$sender),
                from_json(input.to_string()).unwrap(),
            );
            assert_eq!(outcome.is_ok(), $ok, "{input} {outcome:?}");
            let mut messages = Vec::new();
            if let Ok(res) = outcome {
                for sub in res.messages {
                    let msg = serde_json::to_value(sub.msg).unwrap();
                    messages.push(
                        msg.get("any")
                            .or_else(|| msg.get("stargate"))
                            .unwrap_or(&msg)
                            .clone(),
                    );
                }
            }
            println!("{}", json!([input, $ok, messages]));
            messages
        }};
    }
    macro_rules! read {
        ($msg:tt) => {{
            let bytes = query(
                lab.deps().as_ref(),
                env.clone(),
                from_json(json!($msg).to_string()).unwrap(),
            )
            .unwrap();
            let value: Value = serde_json::from_slice(&bytes).unwrap();
            println!("{}", value);
            value
        }};
    }

    assert_eq!(read!({"admin":{}}), json!(alice));
    assert_eq!(read!({"fee_config":{}}), fee);
    assert_eq!(read!({"params":{}}), params);
    assert_eq!(
        read!({"grant_config_by_type_url":{"msg_type_url":"/send"}}),
        grant
    );
    let propose = json!({"propose_admin":{"new_admin":bob}});
    let revoke = json!({"revoke_allowance":{"grantee":alice}});
    exec!(alice, propose.clone(), true);
    assert_eq!(read!({"pending_admin":{}}), json!(bob));
    exec!(bob, revoke.clone(), false);
    exec!(alice, json!({"cancel_proposed_admin":{}}), true);
    exec!(bob, json!({"accept_admin":{}}), false);
    exec!(alice, propose, true);
    exec!(bob, json!({"accept_admin":{}}), true);
    assert_eq!(read!({"admin":{}}), json!(bob));
    exec!(alice, revoke.clone(), false);
    assert_eq!(exec!(bob, revoke, true).len(), 1);
    let deploy = json!({"deploy_fee_grant":{"authz_granter":alice,"authz_grantee":bob}});
    exec!(bob, deploy.clone(), false);
    assert!(exec!(alice, deploy.clone(), true).is_empty());
    let mut other = grant.clone();
    let update =
        |g: &Value| json!({"update_grant_config":{"msg_type_url":"/other","grant_config":g}});
    exec!(bob, update(&other), true);
    exec!(alice, deploy.clone(), false);
    other["optional"] = json!(true);
    exec!(bob, update(&other), true);
    exec!(alice, deploy.clone(), true);
    assert_eq!(
        read!({"grant_config_type_urls":{}}),
        json!(["/other", "/send"])
    );
    let remove = json!({"remove_grant_config":{"msg_type_url":"/other"}});
    exec!(bob, remove.clone(), true);
    exec!(bob, remove, false);
    other["authorization"]["value"] = json!("Ag==");
    for (g, ok) in [(&other, false), (&grant, true)] {
        exec!(
            bob,
            json!({"update_grant_config":{"msg_type_url":"/send","grant_config":g}}),
            true
        );
        exec!(alice, deploy.clone(), ok);
    }
    let basic = any(
        "/cosmos.feegrant.v1beta1.BasicAllowance",
        BasicAllowance::default(),
    );
    let periodic = any(
        "/cosmos.feegrant.v1beta1.PeriodicAllowance",
        PeriodicAllowance {
            basic: Some(BasicAllowance::default()),
            ..Default::default()
        },
    );
    let restricted = any(
        "/cosmos.feegrant.v1beta1.AllowedMsgAllowance",
        AllowedMsgAllowance {
            allowance: Some(basic.clone()),
            allowed_messages: vec!["/send".into()],
        },
    );
    let auth = any(
        "/xion.v1.AuthzAllowance",
        AuthzAllowance {
            allowance: Some(restricted.clone()),
            authz_grantee: "old".into(),
        },
    );
    let contracts = any(
        "/xion.v1.ContractsAllowance",
        ContractsAllowance {
            allowance: Some(periodic.clone()),
            contract_addresses: vec!["target".into()],
        },
    );
    let multi = any(
        "/xion.v1.MultiAnyAllowance",
        MultiAnyAllowance {
            allowances: vec![auth.clone(), contracts.clone()],
        },
    );
    for allowance in [basic, periodic, restricted, auth, contracts, multi] {
        for expiry in [None, Some(600)] {
            let config =
                json!({"description":"test","allowance":envelope(&allowance),"expiration":expiry});
            exec!(
                bob,
                json!({"update_fee_config":{"fee_config":config}}),
                true
            );
            for existing in [false, true] {
                lab.mock.existing = existing;
                let msgs = exec!(alice, deploy.clone(), true);
                assert_eq!(msgs.len(), if existing { 2 } else { 1 });
                if existing {
                    assert_eq!(
                        msgs[0]["type_url"],
                        "/cosmos.feegrant.v1beta1.MsgRevokeAllowance"
                    );
                }
                assert_eq!(
                    msgs.last().unwrap()["type_url"],
                    "/cosmos.feegrant.v1beta1.MsgGrantAllowance"
                );
            }
        }
    }
    exec!(bob, json!({"update_params":{"params":params}}), true);
    exec!(
        bob,
        json!({"withdraw":{"coins":[{"denom":"uxion","amount":"25"}]}}),
        true
    );
    exec!(
        bob,
        json!({"migrate":{"new_code_id":7,"migrate_msg":"e30="}}),
        true
    );
    migrate(lab.deps(), env, from_json(b"{}").unwrap()).unwrap();
}

// Native entry-point checks for the Design pages. Run with _trace.mjs --test.
use cosmwasm_std::{Addr, Empty};
use cw_multi_test::{App, AppResponse, Contract, ContractWrapper, Executor};
use serde_json::{json, Value};

struct Instance {
    app: App,
    address: Addr,
}

impl Instance {
    fn new(code: impl Contract<Empty> + 'static, msg: Value) -> Self {
        let mut app = App::default();
        let id = app.store_code(Box::new(code));
        let address = app
            .instantiate_contract(id, Addr::unchecked("owner"), &msg, &[], "test", None)
            .unwrap();
        Self { app, address }
    }

    fn call(&mut self, sender: &str, msg: Value) -> Result<AppResponse, String> {
        self.app
            .execute_contract(Addr::unchecked(sender), self.address.clone(), &msg, &[])
            .map_err(|err| err.root_cause().to_string())
    }

    fn query(&self, msg: Value) -> Value {
        self.app
            .wrap()
            .query_wasm_smart(&self.address, &msg)
            .unwrap()
    }
}

#[test]
fn recovery() {
    use recovery::recovery::contract::*;
    let mut c = Instance::new(ContractWrapper::new(execute, instantiate, query), json!({}));
    for (v, strict, stmt, expr) in [
        (0, Err("Bad"), Ok(8), Ok(9)),
        (1, Err("Other"), Err("Other"), Ok(9)),
        (7, Ok(7), Ok(9), Ok(7)),
    ] {
        for (handler, expected) in [
            ("strict", strict),
            ("statement", stmt),
            ("expression", expr),
        ] {
            let result = c.call("alice", json!({(handler):{"v":v}}));
            match expected {
                Err(e) => assert_eq!(result.unwrap_err(), e),
                Ok(n) => {
                    result.unwrap();
                    assert_eq!(c.query(json!({"read":{}})), n);
                }
            }
        }
    }
}

#[test]
fn stride() {
    use stride::stride::contract::*;
    let mut c = Instance::new(ContractWrapper::new(execute, instantiate, query), json!({}));
    assert_eq!(c.query(json!({"count":{}})), 10);
    c.call("alice", json!({"advance":{}})).unwrap();
    assert_eq!(c.query(json!({"count":{}})), 12);
}

#[test]
fn directory() {
    use directory::directory::contract::*;
    let mut c = Instance::new(ContractWrapper::new(execute, instantiate, query), json!({}));
    let exact = json!({"exact":{"who":"alice"}});
    let known = json!({"known":{"who":"alice"}});
    let enabled = json!({"enabled":{"who":"alice"}});
    assert!(c
        .app
        .wrap()
        .query_wasm_smart::<bool>(c.address.clone(), &exact)
        .is_err());
    assert_eq!(c.query(known.clone()), false);
    assert_eq!(c.query(enabled.clone()), false);
    for value in [false, true] {
        c.call("alice", json!({"set":{"flag":value}})).unwrap();
        assert_eq!(c.query(exact.clone()), value);
        assert_eq!(c.query(known.clone()), true);
        assert_eq!(c.query(enabled.clone()), value);
    }
}

#[test]
fn reading() {
    use reading::reading::contract::*;
    let mut c = Instance::new(ContractWrapper::new(execute, instantiate, query), json!({}));
    assert_eq!(c.query(json!({"latest":{}})), "missing");
    c.call("alice", json!({"record":{}})).unwrap();
    assert_eq!(
        c.query(json!({"latest":{}})),
        json!({"located":{"point":{"x":3,"y":8}}})
    );
}

#[test]
fn factory() {
    use counter::counter::contract as child;
    use factory::factory::contract::*;
    let mut c = Instance::new(
        ContractWrapper::new(execute, instantiate, query).with_reply(reply),
        json!({}),
    );
    let id = c.app.store_code(Box::new(ContractWrapper::new(
        child::execute,
        child::instantiate,
        child::query,
    )));
    assert_eq!(c.query(json!({"created":{}})), false);
    c.call("alice", json!({"create":{"code_id":id,"init":"e30="}}))
        .unwrap();
    assert_eq!(c.query(json!({"created":{}})), true);
}

#[test]
fn relay() {
    use cosmwasm_std::{
        from_json,
        testing::{mock_dependencies, mock_env, mock_info},
        to_json_binary, ContractResult, CosmosMsg, SystemResult, WasmMsg, WasmQuery,
    };
    use relay::relay::contract::*;
    let mut deps = mock_dependencies();
    let env = mock_env();
    let alice = mock_info("alice", &[]);
    instantiate(
        deps.as_mut(),
        env.clone(),
        alice.clone(),
        from_json(br#"{"token":"token"}"#).unwrap(),
    )
    .unwrap();
    deps.querier.update_wasm(|q| {
        let WasmQuery::Smart { contract_addr, msg } = q else {
            panic!()
        };
        assert_eq!(contract_addr, "token");
        assert_eq!(from_json::<Value>(msg).unwrap(), json!({"token_info":{}}));
        SystemResult::Ok(ContractResult::Ok(
            to_json_binary(
                &json!({"name":"Test","symbol":"TST","decimals":6,"total_supply":"100"}),
            )
            .unwrap(),
        ))
    });
    let response = execute(
        deps.as_mut(),
        env.clone(),
        alice.clone(),
        from_json(br#"{"inspect":{}}"#).unwrap(),
    )
    .unwrap();
    let CosmosMsg::Wasm(WasmMsg::Execute {
        contract_addr,
        msg,
        funds,
    }) = &response.messages[0].msg
    else {
        panic!()
    };
    assert!(funds.is_empty());
    assert_eq!(contract_addr, &env.contract.address.to_string());
    assert_eq!(
        from_json::<Value>(msg).unwrap(),
        json!({"record":{"name":"Test"}})
    );
    assert!(execute(deps.as_mut(), env.clone(), alice, from_json(msg).unwrap()).is_err());
    let record = execute(
        deps.as_mut(),
        env,
        mock_info(contract_addr, &[]),
        from_json(msg).unwrap(),
    )
    .unwrap();
    assert_eq!(record.attributes[0].value, "Test");
}

#[test]
fn gauge() {
    use gauge::gauge::contract::*;
    let mut c = Instance::new(ContractWrapper::new(execute, instantiate, query), json!({}));
    assert!(c
        .call("alice", json!({"record":{"station":7,"units":42}}))
        .is_err());
    let err = c
        .call("alice", json!({"record":{"station":7,"units":"0"}}))
        .unwrap_err();
    assert_eq!(err, include_str!("gauge-error.txt").trim());
    let response = c
        .call("alice", json!({"record":{"station":7,"units":"42"}}))
        .unwrap();
    let event = response
        .events
        .iter()
        .find(|e| e.ty == "wasm-measured")
        .unwrap();
    assert!(event
        .attributes
        .iter()
        .any(|a| a.key == "station" && a.value == "7"));
    assert!(event
        .attributes
        .iter()
        .any(|a| a.key == "units" && a.value == "42"));
    assert_eq!(c.query(json!({"latest":{}})), "42");
}

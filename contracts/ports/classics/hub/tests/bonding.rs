// SPDX-License-Identifier: GPL-3.0-or-later
// Modified 2026-12-22 from the Eris hub tests_uniform::bonding and queuing_unbond.
#[path = "../../tests/support/mod.rs"]
mod support;
use cosmwasm_std::{to_json_binary, Addr};
use cw_multi_test::{ContractWrapper, Executor};
use liquid_hub::liquid_hub::contract as hub;
use serde_json::{json, Value};

#[test]
fn bonding() {
    let mut runs = support::replay("build/replay.json", |app| {
        app.store_code(support::token());
        app.store_code(Box::new(ContractWrapper::new(
            hub::execute,
            hub::instantiate,
            hub::query,
        )));
    });
    let cases: Value =
        serde_json::from_slice(&std::fs::read("build/replay.json").unwrap()).unwrap();
    let totals = &cases[0]["steps"][4]["values"];
    assert_eq!(totals["Receipts"], "1012043");
    assert_eq!(totals["Bonded uluna"], "1037345");
    let app = &mut runs[0];
    let shares: Value = app
        .wrap()
        .query_wasm_smart("contract0", &json!({"balance":{"address":"user_3"}}))
        .unwrap();
    assert_eq!(shares["balance"], "12043");
    assert_eq!(
        app.wrap()
            .query_balance("user_2", "uluna")
            .unwrap()
            .amount
            .u128(),
        41000
    );
    let msg = json!({"receive":{"sender":"hacker","amount":"69420","msg":to_json_binary(&json!({"queue_unbond":{}})).unwrap()}});
    assert!(app
        .execute_contract(
            Addr::unchecked("random_token"),
            Addr::unchecked("contract1"),
            &msg,
            &[]
        )
        .is_err());
    assert!(app
        .execute_contract(
            Addr::unchecked("user_2"),
            Addr::unchecked("contract1"),
            &json!({"withdraw_unbonded":{}}),
            &[]
        )
        .is_err());
}

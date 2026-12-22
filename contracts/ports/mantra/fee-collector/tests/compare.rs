#![cfg(test)]
#[path = "../build/upstream/contracts/fee-collector/tests/integration.rs"]
mod original;
#[path = "../build/translated.rs"]
mod translated;

use cw_multi_test::IntoBech32;
use serde_json::{json, Value};

// Compare the exact query wire result and the response attributes after
// every successful call. Both suites use the same Bech32 address strings.
macro_rules! exercise {
    ($name:ident, $std:ident, $module:path) => {
        #[allow(deprecated)]
        fn $name() -> Vec<Value> {
            use $module as contract;
            use $std::{coins, from_json, testing::{mock_dependencies, mock_env, mock_info}, Storage};
            let mut deps=mock_dependencies();
            let mut env=mock_env();
            env.block.height=25;
            let admin="admin".into_bech32().to_string();
            let alice="alice".into_bech32().to_string();
            let init=contract::instantiate(deps.as_mut(),env.clone(),mock_info(&admin,&[]),from_json(b"{}").unwrap()).unwrap();
            let mut results=vec![json!(init.attributes)];
            let offer = |expiry:Value| json!({"transfer_ownership":{"new_owner":alice,"expiry":expiry}});
            let accept=json!("accept_ownership");
            let renounce=json!("renounce_ownership");
            for (sender,action,paid,ok) in [
                (&admin,offer(Value::Null),true,false),
                (&alice,offer(Value::Null),false,false),
                (&admin,offer(json!({"at_height":25})),false,true),
                (&alice,accept.clone(),false,false),
                (&admin,offer(json!({"at_height":26})),false,true),
                (&alice,accept.clone(),true,false),
                (&alice,accept,false,true),
                (&admin,renounce.clone(),false,false),
                (&alice,renounce,false,true),
                (&alice,offer(Value::Null),false,false)
            ] {
                let msg=json!({"update_ownership":action}).to_string();
                let funds=if paid { coins(1,"uom") } else {vec![]};
                let before=deps.storage.get(b"ownership");
                let tx=contract::execute(deps.as_mut(),env.clone(),mock_info(sender,&funds),from_json(&msg).unwrap());
                assert_eq!(tx.is_ok(),ok,"{msg}: {tx:?}");
                if let Ok(tx)=tx { results.push(json!(tx.attributes)); }
                else {assert_eq!(deps.storage.get(b"ownership"),before);}
                let bytes=contract::query(deps.as_ref(),env.clone(),from_json(br#"{"ownership":{}}"#).unwrap()).unwrap();
                assert_eq!(Some(bytes.to_vec()),deps.storage.get(b"ownership"));
                results.push(json!(bytes));
            }
            results.push(json!(deps.storage.get(b"contract_info").unwrap()));
            results
        }
    }
}
exercise!(upstream_cases, cosmwasm_std, fee_collector::contract);
exercise!(port_cases, cw15, generated::fee_collector::contract);

#[test]
fn attributes_expiry_payments_and_renunciation() {
    assert_eq!(upstream_cases(), port_cases());
}

#[test]
fn no_migration_on_the_wire() {
    use generated::fee_collector::contract::migrate;
    use mantra_dex_std::fee_collector::MigrateMsg;
    let schema: Value = serde_json::from_str(include_str!(
        "../build/upstream/contracts/fee-collector/schema/fee-collector.json"
    ))
    .unwrap();
    assert_eq!(schema["migrate"]["enum"], json!([]));
    assert!(cosmwasm_std::from_json::<MigrateMsg>(b"{}").is_err());
    let mut deps = cw15::testing::mock_dependencies();
    for (name, version) in [
        ("other", "0.9.0"),
        ("mantra:fee-collector", "0.9.0"),
        ("mantra:fee-collector", "1.0.0"),
    ] {
        cw2::set_contract_version(&mut deps.storage, name, version).unwrap();
        assert!(migrate(
            deps.as_mut(),
            cw15::testing::mock_env(),
            cw15::from_json(b"{}").unwrap()
        )
        .is_err());
        let current = cw2::get_contract_version(&deps.storage).unwrap();
        assert_eq!(current.contract, name);
        assert_eq!(current.version, version);
    }
}

#[test]
fn before_send_hooks() {
    use cw15::{
        from_json,
        testing::{mock_dependencies, mock_env, mock_info},
    };
    use transfer_limit::transfer_limit::contract::*;
    let mut deps = mock_dependencies();
    instantiate(
        deps.as_mut(),
        mock_env(),
        mock_info("alice", &[]),
        from_json(br#"{"limit":"10"}"#).unwrap(),
    )
    .unwrap();
    for (hook, amount, allowed) in [
        ("block_before_send", 10, true),
        ("block_before_send", 11, false),
        ("track_before_send", 11, true),
    ] {
        let msg = json!({(hook):{"from":"alice","to":"bob","amount":{"denom":"factory/issuer/pass","amount":amount.to_string()}}});
        let result = sudo(
            deps.as_mut(),
            mock_env(),
            from_json(msg.to_string()).unwrap(),
        );
        assert_eq!(result.is_ok(), allowed);
    }
    let saved = query(
        deps.as_ref(),
        mock_env(),
        from_json(br#"{"last_tracked":{}}"#).unwrap(),
    )
    .unwrap();
    assert_eq!(saved.as_slice(), br#""11""#);
}

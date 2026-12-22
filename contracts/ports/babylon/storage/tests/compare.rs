#![cfg(test)]
#![allow(deprecated)]

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{cell::Cell, marker::PhantomData, rc::Rc};

// The upstream dependency uses CosmWasm 2.x. Both hosts receive the same
// JSON, and return raw storage entries, attributes and query bytes.
type Snapshot = (Vec<(Vec<u8>, Vec<u8>)>, Value, Vec<Vec<u8>>);

fn mock(request: Value, finalized: Option<u64>) -> Result<Value, String> {
    if request == json!({"btc_tip":{}}) {
        return Ok(json!({"header_info":{"height":840000,"header":{
            "version":1,"prev_blockhash":"a".repeat(64),"merkle_root":"b".repeat(64),
            "time":1713571767,"bits":1,"nonce":2
        }}}));
    }
    if request == json!({"epoch":{}}) {
        return Ok(json!({"epoch":4}));
    }
    assert_eq!(request, json!({"latest_finalized_epoch_info":{}}));
    let epoch = finalized.ok_or("No finalized epoch")?;
    Ok(json!({"epoch_info":{"epoch_number":epoch,"last_block_height":epoch*10}}))
}

macro_rules! host {
    ($std:ident, $query:ty, $epoch:expr) => {{
        use $std::{
            testing::{MockApi, MockQuerier, MockStorage},
            to_json_binary, ContractResult, OwnedDeps, SystemResult,
        };
        let epoch = Rc::clone(&$epoch);
        let querier = MockQuerier::<$query>::new(&[]).with_custom_handler(move |request| {
            SystemResult::Ok(match mock(json!(request), epoch.get()) {
                Ok(response) => ContractResult::Ok(to_json_binary(&response).unwrap()),
                Err(e) => ContractResult::Err(e),
            })
        });
        OwnedDeps {
            storage: MockStorage::new(),
            api: MockApi::default(),
            querier,
            custom_query_type: PhantomData,
        }
    }};
}

macro_rules! exercise {
    ($name:ident, $std:ident, $query:ty, $contract:path) => {
        fn $name() -> Snapshot {
            use $contract as contract;
            use $std::{testing::{mock_env,mock_info},from_json,to_json_binary,Order,Storage};
            let epoch=Rc::new(Cell::new(Some(3)));
            let mut deps=host!($std,$query,epoch);
            let env=mock_env();
            let info=mock_info("alice",&[]);
            contract::instantiate(deps.as_mut(),env.clone(),info.clone(),from_json(b"{}").unwrap()).unwrap();
            let save = |data| from_json(to_json_binary(&json!({"save_data":{"data":data}})).unwrap()).unwrap();
            let read = |key:&str| from_json(to_json_binary(&json!({"query_data":{"data_hash":key}})).unwrap()).unwrap();
            let key=format!("{:x}",Sha256::digest([1,2,3,4,5]));
            assert!(contract::query(deps.as_ref(),env.clone(),read(&key)).is_err());
            for bad in ["1","zz"] {
                assert!(contract::execute(deps.as_mut(),env.clone(),info.clone(),save(bad)).is_err());
            }
            // Adapted from Babylon's Test5Wasm. This revision calls the query query_data.
            let tx=contract::execute(deps.as_mut(),env.clone(),info.clone(),save("0102030405")).unwrap();
            assert_eq!(tx.attributes.last().unwrap().value,key);
            assert!(contract::execute(deps.as_mut(),env.clone(),info.clone(),save("0102030405")).is_err());
            let mut responses=vec![];
            for finalized in [Some(3),Some(4),Some(5),None] {
                epoch.set(finalized);
                let bytes=contract::query(deps.as_ref(),env.clone(),read(&key)).unwrap();
                let actual:Value = serde_json::from_slice(&bytes).unwrap();
                assert_eq!(actual,json!({
                    "finalized":finalized.unwrap_or(0)>=4,
                    "latest_finalized_epoch":finalized.unwrap_or(0).to_string(),
                    "data":{"data":"0102030405","btc_height":"840000","btc_timestamp":"1713571767","saved_at_btc_epoch":"4"}
                }));
                responses.push(bytes.to_vec());
            }
            contract::execute(deps.as_mut(),env.clone(),info.clone(),save("AbCD")).unwrap();
            assert!(contract::execute(deps.as_mut(),env,info,save("abcd")).is_err());
            (deps.storage.range(None,None,Order::Ascending).collect(),json!(tx.attributes),responses)
        }
    };
}

exercise!(
    original,
    cw2,
    babylon_bindings::BabylonQuery,
    storage_contract::contract
);
exercise!(
    port,
    cw1,
    timestamp_storage::timestamp_storage::types::BabylonQuery,
    timestamp_storage::timestamp_storage::contract
);

#[test]
fn storage_and_finalization() {
    let (original_state, original_attrs, original_queries) = original();
    let (state, attrs, queries) = port();
    assert_eq!(attrs, original_attrs);
    assert_eq!(queries, original_queries);
    assert_eq!(state, original_state);
}

#[test]
fn last_finalized_height() {
    use checkpoint::checkpoint::{contract::*, types::BabylonQuery};
    use cw1::{
        from_json,
        testing::{mock_env, mock_info},
    };
    let epoch = Rc::new(Cell::new(Some(3)));
    let mut deps = host!(cw1, BabylonQuery, epoch);
    instantiate(
        deps.as_mut(),
        mock_env(),
        mock_info("alice", &[]),
        from_json(b"{}").unwrap(),
    )
    .unwrap();
    let status = |height: u64| {
        query(
            deps.as_ref(),
            mock_env(),
            from_json(json!({"status":{"height":height}}).to_string()).unwrap(),
        )
    };
    for h in [30, 31] {
        let data: Value = from_json(status(h).unwrap()).unwrap();
        assert_eq!(
            data,
            json!({"height":h,"last_finalized_height":30,"finalized":h==30})
        );
    }
    assert!(status(0).is_err());
    epoch.set(None);
    assert!(status(30).is_err());
}

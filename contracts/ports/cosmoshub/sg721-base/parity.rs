#[test]
fn nft_messages() {
    use serde_json::{json, Value};
    let (mut app, address) = proper_instantiate();
    let minter: Value = app
        .wrap()
        .query_wasm_smart(&address, &json!({"minter": {}}))
        .unwrap();
    let issuer = minter["minter"].as_str().unwrap();
    macro_rules! execute {
        ($sender:expr, $msg:tt) => {
            app.execute_contract(Addr::unchecked($sender), address.clone(), &json!($msg), &[])
        };
    }
    macro_rules! query {
        ($msg:tt) => {
            app.wrap()
                .query_wasm_smart::<Value>(&address, &json!($msg))
                .unwrap()
        };
    }
    for id in ["B", "A", "C"] {
        execute!(issuer, {"mint":{"token_id":id, "owner":"alice", "token_uri":"ipfs://example", "extension":null}}).unwrap();
    }
    assert!(execute!(issuer, {"mint":{"token_id":"A","owner":"bob","extension":{}}}).is_err());
    assert!(execute!("alice", {"mint":{"token_id":"D","owner":"alice","extension":{}}}).is_err());
    assert_eq!(
        query!({"all_tokens":{"start_after":"A","limit":1}}),
        json!({"tokens":["B"]})
    );
    assert_eq!(
        query!({"tokens":{"owner":"alice","limit":0}}),
        json!({"tokens":[]})
    );
    assert_eq!(
        query!({"approval":{"spender":"alice","token_id":"A"}}),
        json!({"approval":{"spender":"alice","expires":{"never":{}}}})
    );
    let expiry = app.block_info().height + 1;
    execute!("alice", {"approve":{"spender":"bob","token_id":"A","expires":{"at_height":expiry}}})
        .unwrap();
    assert!(execute!("bob", {"approve":{"spender":"carol","token_id":"A"}}).is_err());
    app.update_block(|block| block.height = expiry);
    assert_eq!(
        query!({"approvals":{"token_id":"A"}}),
        json!({"approvals":[]})
    );
    assert_eq!(
        query!({"approvals":{"token_id":"A","include_expired":true}})["approvals"][0]["spender"],
        "bob"
    );
    assert!(execute!("bob", {"transfer_nft":{"recipient":"carol","token_id":"A"}}).is_err());
    execute!("alice", {"approve_all":{"operator":"carol"}}).unwrap();
    assert_eq!(
        query!({"all_operators":{"owner":"alice"}}),
        json!({"operators":[{"spender":"carol","expires":{"never":{}}}]})
    );
    execute!("carol", {"approve":{"spender":"bob","token_id":"A"}}).unwrap();
    execute!("alice", {"revoke_all":{"operator":"carol"}}).unwrap();
    assert!(execute!("carol", {"burn":{"token_id":"A"}}).is_err());
    let metadata = query!({"collection_info":{}});
    execute!("bob", {"transfer_nft":{"recipient":"dave","token_id":"A"}}).unwrap();
    assert_eq!(query!({"collection_info":{}}), metadata);
    assert!(execute!("bob", {"transfer_nft":{"recipient":"alice","token_id":"A"}}).is_err());
    assert_eq!(
        query!({"all_nft_info":{"token_id":"A","include_expired":true}}),
        json!({"access":{"owner":"dave","approvals":[]},"info":{"token_uri":"ipfs://example","extension":null}})
    );
    assert_eq!(
        query!({"tokens":{"owner":"alice"}}),
        json!({"tokens":["B","C"]})
    );
    execute!("alice", {"approve":{"spender":"bob","token_id":"C"}}).unwrap();
    execute!("alice", {"revoke":{"spender":"bob","token_id":"C"}}).unwrap();
    assert!(execute!("bob", {"burn":{"token_id":"C"}}).is_err());
    assert!(
        execute!("dave", {"send_nft":{"token_id":"A","contract":"missing","msg":"e30="}}).is_err()
    );
    assert_eq!(query!({"owner_of":{"token_id":"A"}})["owner"], "dave");
    execute!("dave", {"burn":{"token_id":"A"}}).unwrap();
    assert_eq!(query!({"num_tokens":{}}), json!({"count":2}));
    assert_eq!(query!({"tokens":{"owner":"dave"}}), json!({"tokens":[]}));
    assert!(
        execute!("creator", {"update_collection_info":{"collection_info":{"image":"invalid"}}})
            .is_err()
    );
    execute!(issuer, {"update_start_trading_time":null}).unwrap();
    assert!(query!({"collection_info":{}})["start_trading_time"].is_null());
}

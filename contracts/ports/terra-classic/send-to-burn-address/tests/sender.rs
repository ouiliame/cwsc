// Both versions receive the same JSON and historical treasury replies.
use classic_sender::classic_sender::{contract as sender, types::TerraQueryWrapper};
use cosmwasm_std::{testing::*, *};
use serde_json::{json, Value};
use tax_preview::tax_preview as preview;

const EXECUTE: &[u8] = br#"{"send_to_burn_account":{}}"#;
const SINK: &str = "terra1sk06e3dyexuq4shw77y3dsv480xv42mq73anxu";

fn treasury(msg: Value) -> Value {
    assert_eq!(msg["route"], "treasury");
    let request = &msg["query_data"];
    if request == &json!({"tax_rate":{}}) {
        return json!({"rate":"0.1"});
    }
    let cap = match request["tax_cap"]["denom"].as_str().unwrap() {
        "uluna" => "30",
        "uusd" => "1000",
        "ukrw" => "0",
        _ => panic!("unexpected denomination"),
    };
    json!({"cap":cap})
}

fn original_send(funds: &[Coin]) -> Value {
    use legacy::{testing::*, *};
    use original::contract;
    let old: Vec<legacy::Coin> = serde_json::from_value(json!(funds)).unwrap();
    // serde-json-wasm 0.3 rejects maps. Serialize the mock JSON before giving it to the old host.
    let querier =
        MockQuerier::<terra_cosmwasm::TerraQueryWrapper>::new(&[(MOCK_CONTRACT_ADDR, &old)])
            .with_custom_handler(|req| {
                SystemResult::Ok(ContractResult::Ok(
                    serde_json::to_vec(&treasury(json!(req))).unwrap().into(),
                ))
            });
    let mut deps = OwnedDeps {
        storage: MockStorage::default(),
        api: MockApi::default(),
        querier,
    };
    let info = mock_info("anyone", &[]);
    contract::instantiate(
        deps.as_mut(),
        mock_env(),
        info.clone(),
        from_slice(b"{}").unwrap(),
    )
    .unwrap();
    let response = contract::execute(
        deps.as_mut(),
        mock_env(),
        info,
        from_slice(EXECUTE).unwrap(),
    )
    .unwrap();
    assert_eq!(response.messages.len(), 1);
    json!(response.messages[0].msg)
}

fn port_send(funds: &[Coin]) -> Value {
    let querier = MockQuerier::<TerraQueryWrapper>::new(&[(MOCK_CONTRACT_ADDR, funds)])
        .with_custom_handler(|req| {
            SystemResult::Ok(ContractResult::Ok(
                to_json_binary(&treasury(json!(req))).unwrap(),
            ))
        });
    let mut deps = OwnedDeps {
        storage: MockStorage::default(),
        api: MockApi::default(),
        querier,
        custom_query_type: std::marker::PhantomData,
    };
    let info = mock_info("anyone", &[]);
    sender::instantiate(
        deps.as_mut(),
        mock_env(),
        info.clone(),
        from_json(b"{}").unwrap(),
    )
    .unwrap();
    let response =
        sender::execute(deps.as_mut(), mock_env(), info, from_json(EXECUTE).unwrap()).unwrap();
    assert_eq!(response.messages.len(), 1);
    json!(response.messages[0].msg)
}

fn compare(funds: Vec<Coin>, expected: Vec<Coin>) {
    let send = json!({"bank":{"send":{"to_address":SINK,"amount":expected}}});
    assert_eq!(original_send(&funds), send);
    assert_eq!(port_send(&funds), send);
}

#[test]
fn capped_and_uncapped() {
    compare(
        vec![coin(50, "ukrw"), coin(110, "uluna"), coin(111, "uusd")],
        vec![coin(50, "ukrw"), coin(80, "uluna"), coin(11, "uusd")],
    );
}
#[test]
fn one_unit_and_empty_bank() {
    compare(coins(1, "uusd"), coins(1, "uusd"));
    compare(vec![], vec![]);
}
#[test]
fn preview_deductions() {
    let funds = [coin(110, "uluna"), coin(111, "uusd")];
    let querier = MockQuerier::<preview::types::TerraQueryWrapper>::new(&[("holder", &funds)])
        .with_custom_handler(|req| {
            SystemResult::Ok(ContractResult::Ok(
                to_json_binary(&treasury(json!(req))).unwrap(),
            ))
        });
    let deps = OwnedDeps {
        storage: MockStorage::default(),
        api: MockApi::default(),
        querier,
        custom_query_type: std::marker::PhantomData,
    };
    let request = from_json(br#"{"deductions":{"account":"holder"}}"#).unwrap();
    let data = preview::contract::query(deps.as_ref(), mock_env(), request).unwrap();
    assert_eq!(
        from_json::<Vec<Coin>>(data).unwrap(),
        vec![coin(30, "uluna"), coin(100, "uusd")]
    );
}

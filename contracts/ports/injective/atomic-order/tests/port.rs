// The fixture uses CosmWasm 3.x. Convert the inputs at the host boundary
// so both versions exercise the original mock market and assertion code.
use atomic_order::atomic_order::{
    contract,
    error::ContractError,
    types::{InjectiveMsg, InjectiveQuery},
};
use cosmwasm_std::{DepsMut, Env, MessageInfo, Reply, Response};
use cw_multi_test::addons::MockApiBech32;
use injective_cosmwasm::{InjectiveMsgWrapper, InjectiveQueryWrapper};

pub use super::contract::ATOMIC_ORDER_REPLY_ID;

type Deps<'a> = DepsMut<'a, InjectiveQueryWrapper>;
type Result = std::result::Result<Response<InjectiveMsgWrapper>, ContractError>;

struct Queries<'a>(&'a dyn cosmwasm_std::Querier);
impl cw15::Querier for Queries<'_> {
    fn raw_query(&self, bin: &[u8]) -> cw15::QuerierResult {
        cw15::from_json(
            cosmwasm_std::to_json_binary(&self.0.raw_query(bin))
                .unwrap()
                .as_slice(),
        )
        .unwrap()
    }
}

fn invoke(
    deps: Deps,
    f: impl FnOnce(
        cw15::DepsMut<InjectiveQuery>,
    ) -> std::result::Result<cw15::Response<InjectiveMsg>, ContractError>,
) -> Result {
    use cw15::Storage;
    let queries = Queries(&*deps.querier);
    let mut storage = cw15::testing::MockStorage::new();
    let keys = [b"state".as_slice(), b"cache", b"contract_info"];
    for key in keys {
        if let Some(data) = deps.storage.get(key) {
            storage.set(key, &data);
        }
    }
    let response = f(cw15::DepsMut {
        storage: &mut storage,
        api: &MockApiBech32::new("inj"),
        querier: cw15::QuerierWrapper::new(&queries),
    })?;
    for key in keys {
        match storage.get(key) {
            Some(data) => deps.storage.set(key, &data),
            None => deps.storage.remove(key),
        }
    }
    Ok(cosmwasm_std::from_json(cw15::to_json_binary(&response)?.as_slice()).unwrap())
}

macro_rules! convert {
    ($value:expr) => {
        cw15::from_json(cosmwasm_std::to_json_binary(&$value).unwrap().as_slice()).unwrap()
    };
}

pub fn instantiate(
    deps: Deps,
    env: Env,
    info: MessageInfo,
    msg: super::msg::InstantiateMsg,
) -> Result {
    invoke(deps, |d| {
        contract::instantiate(d, convert!(env), convert!(info), convert!(msg))
    })
}

pub fn execute(deps: Deps, env: Env, info: MessageInfo, msg: super::msg::ExecuteMsg) -> Result {
    invoke(deps, |d| {
        contract::execute(d, convert!(env), convert!(info), convert!(msg))
    })
}

pub fn reply(deps: Deps, env: Env, msg: Reply) -> Result {
    let result = msg.result.into_result().unwrap();
    let response = result.msg_responses.first().unwrap();
    assert_eq!(
        response.type_url,
        "/injective.exchange.v1beta1.MsgCreateSpotMarketOrderResponse"
    );
    let legacy = cw15::Reply {
        id: msg.id,
        result: cw15::SubMsgResult::Ok(cw15::SubMsgResponse {
            events: vec![],
            data: Some(cw15::Binary::from(response.value.as_slice())),
        }),
    };
    invoke(deps, |d| contract::reply(d, convert!(env), legacy))
}

const ID: &str = "0x78c2d3af98c517b164070a739681d4bd4d293101e7ffc3a30968945329b47ec6";

#[test]
fn market_value_threshold() {
    use market_rules::market_rules::{contract::query, msg::QueryMsg, types::Limits};
    let upstream = super::translated::test_deps();
    let host = Queries(&upstream.querier);
    let deps = cw15::Deps {
        storage: &cw15::testing::MockStorage::new(),
        api: &MockApiBech32::new("inj"),
        querier: cw15::QuerierWrapper::new(&host),
    };
    let check = |price: &str| {
        query(
            deps,
            cw15::testing::mock_env(),
            QueryMsg::CheckValue {
                market_id: ID.to_string(),
                quantity: "2".parse().unwrap(),
                price: price.parse().unwrap(),
            },
        )
    };
    for (price, value, accepted) in [("0.49", "0.98", false), ("0.5", "1", true)] {
        let result: Limits = cw15::from_json(check(price).unwrap()).unwrap();
        assert_eq!(result.ticker, "INJ/USDT");
        assert_eq!(result.minimum.to_string(), "1");
        assert_eq!(result.value.to_string(), value);
        assert_eq!(result.meets_minimum, accepted);
    }
    assert!(check("-1").is_err());
}

#[test]
fn order_wire_format_and_pending_state() {
    use atomic_order::atomic_order::{msg as port_msg, state};
    use cw15::{
        from_json,
        testing::{mock_info, MockStorage},
        OwnedDeps,
    };
    use injective_cosmwasm::inj_mock_env;
    use serde_json::{json, to_value};
    let mut upstream = super::translated::test_deps();
    let mut deps = OwnedDeps {
        storage: MockStorage::new(),
        api: MockApiBech32::new("inj"),
        querier: Queries(&upstream.querier),
        custom_query_type: std::marker::PhantomData,
    };
    let env: cw15::Env = convert!(inj_mock_env());
    let creator = mock_info("owner", &[]);
    let init = |s: &str| port_msg::InstantiateMsg {
        market_id: s.into(),
    };
    for invalid in ["0xab".to_string(), ID.replace("0x", "0X")] {
        assert!(
            contract::instantiate(deps.as_mut(), env.clone(), creator.clone(), init(&invalid))
                .is_err()
        );
    }
    let mixed = format!("0x{}", ID[2..].to_uppercase());
    let msg = json!({"market_id":mixed});
    contract::instantiate(
        deps.as_mut(),
        env.clone(),
        creator.clone(),
        from_json(msg.to_string()).unwrap(),
    )
    .unwrap();
    assert_eq!(state::CONFIG.load(&deps.storage).unwrap().market_id, ID);
    let trade = json!({"swap_spot":{"quantity":"8","price":"1000"}});
    let swap = || from_json::<port_msg::ExecuteMsg>(trade.to_string()).unwrap();
    for funds in [vec![], cw15::coins(7999, "usdt")] {
        assert!(contract::execute(
            deps.as_mut(),
            env.clone(),
            mock_info("alice", &funds),
            swap()
        )
        .is_err());
        assert!(!state::CACHE.exists(&deps.storage));
    }
    let buyer = mock_info("alice", &cw15::coins(9000, "usdt"));
    let result = contract::execute(deps.as_mut(), env.clone(), buyer.clone(), swap()).unwrap();
    assert!(state::CACHE.exists(&deps.storage));
    assert!(contract::execute(deps.as_mut(), env.clone(), buyer, swap()).is_err());
    drop(deps);
    let creator = cosmwasm_std::testing::message_info(&cosmwasm_std::Addr::unchecked("owner"), &[]);
    super::contract::instantiate(
        upstream.as_mut(),
        inj_mock_env(),
        creator,
        serde_json::from_value(msg).unwrap(),
    )
    .unwrap();
    let buyer = cosmwasm_std::testing::message_info(
        &cosmwasm_std::Addr::unchecked("alice"),
        &cosmwasm_std::coins(9000, "usdt"),
    );
    let reference = super::contract::execute(
        upstream.as_mut(),
        inj_mock_env(),
        buyer,
        serde_json::from_value(trade).unwrap(),
    )
    .unwrap();
    assert_eq!(
        to_value(&result.messages[0].msg).unwrap(),
        to_value(&reference.messages[0].msg).unwrap()
    );
    assert_eq!(result.messages[0].id, reference.messages[0].id);
}

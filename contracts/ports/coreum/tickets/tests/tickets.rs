// Copyright 2025 wanesurf. Apache-2.0. Ticket cases adapted from src/test.rs at
// Coreum-Labs/coreum_fun-contract@aaaf4405a8aa797f49b163c3085b4945e361a910.
// Replace CoreumTestApp and the prebuilt Wasm with two native entry points.
use coreum_wasm_sdk::types::coreum::asset::ft::v1::{
    MsgBurn, MsgIssue, MsgMint, QueryBalanceRequest, QueryBalanceResponse,
};
use cosmwasm_std::{
    self as cw,
    testing::{mock_dependencies, mock_env, mock_info},
};
use original::contract as reference;
use prost::Message;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use tickets::tickets::contract as port;
use upstream::testing::{message_info, MockApi, MockStorage};

const PRICE: u128 = 200_000_000;
const UNIT: u128 = 1_000_000;
const DENOM: &str = "uticket-contract1";
const WAITING: &str = "WinnerSelectedUndelegationInProcess";
const READY: &str = "UndelegationCompletedTokensCanBeBurned";

#[derive(Default)]
struct Assets(BTreeMap<String, u128>);

impl upstream::Querier for Assets {
    fn raw_query(&self, request: &[u8]) -> upstream::QuerierResult {
        let upstream::QueryRequest::Grpc(q) =
            upstream::from_json::<upstream::QueryRequest<upstream::Empty>>(request).unwrap()
        else {
            panic!("unexpected query")
        };
        assert_eq!(q.path, "/coreum.asset.ft.v1.Query/Balance");
        let req = QueryBalanceRequest::decode(q.data.as_slice()).unwrap();
        assert_eq!(req.denom, DENOM);
        let resp = QueryBalanceResponse {
            balance: self
                .0
                .get(&req.account)
                .copied()
                .unwrap_or_default()
                .to_string(),
            ..Default::default()
        };
        upstream::SystemResult::Ok(upstream::ContractResult::Ok(resp.encode_to_vec().into()))
    }
}

struct Sale {
    old: upstream::OwnedDeps<MockStorage, MockApi, Assets>,
    new: cw::OwnedDeps<cw::testing::MockStorage, cw::testing::MockApi, cw::testing::MockQuerier>,
    old_env: upstream::Env,
    new_env: cw::Env,
    owner: String,
    supply: u128,
}

fn stargate(msg: &cw::CosmosMsg) -> (&str, &[u8]) {
    let cw::CosmosMsg::Stargate { type_url, value } = msg else {
        panic!("expected Stargate")
    };
    (type_url, value.as_slice())
}

fn compare(before: upstream::Response, after: &cw::Response) {
    assert_eq!(
        serde_json::to_value(before.attributes).unwrap(),
        serde_json::to_value(&after.attributes).unwrap()
    );
    // The ticket-only port holds principal locally.
    let mut actual = after.messages.iter();
    for msg in before.messages {
        match msg.msg {
            upstream::CosmosMsg::Staking(_) => (),
            upstream::CosmosMsg::Any(any) => {
                assert_eq!(
                    stargate(&actual.next().unwrap().msg),
                    (any.type_url.as_str(), any.value.as_slice())
                );
            }
            upstream::CosmosMsg::Bank(bank) => {
                let cw::CosmosMsg::Bank(got) = &actual.next().unwrap().msg else {
                    panic!("missing refund")
                };
                assert_eq!(
                    serde_json::to_value(bank).unwrap(),
                    serde_json::to_value(got).unwrap()
                );
            }
            other => panic!("unexpected {other:?}"),
        }
    }
    assert!(actual.next().is_none());
}

impl Sale {
    fn start(total: u128, price: u128, limit: u128) -> Option<Self> {
        let mut old = upstream::OwnedDeps {
            storage: MockStorage::default(),
            api: MockApi::default(),
            querier: Assets::default(),
            custom_query_type: std::marker::PhantomData,
        };
        let mut new = mock_dependencies();
        let owner = old.api.addr_make("admin");
        let mut old_env = upstream::testing::mock_env();
        old_env.contract.address = upstream::Addr::unchecked("contract1");
        let mut new_env = mock_env();
        new_env.contract.address = cw::Addr::unchecked("contract1");
        let msg = json!({
            "ticket_token_symbol":"TICKET", "core_denom":"ucore", "validator_address":"validator",
            "total_tickets":total.to_string(), "ticket_price":price.to_string(), "max_tickets_per_user":limit.to_string()
        }).to_string();
        let a = reference::instantiate(
            old.as_mut(),
            old_env.clone(),
            message_info(&owner, &upstream::coins(10_000_000, "ucore")),
            upstream::from_json(&msg).unwrap(),
        );
        let b = port::instantiate(
            new.as_mut(),
            new_env.clone(),
            mock_info(owner.as_str(), &cw::coins(10_000_000, "ucore")),
            cw::from_json(&msg).unwrap(),
        );
        if a.is_err() && b.is_err() {
            return None;
        }
        let response = b.unwrap();
        compare(a.unwrap(), &response);
        let (url, raw) = stargate(&response.messages[0].msg);
        assert_eq!(url, "/coreum.asset.ft.v1.MsgIssue");
        let issue = MsgIssue::decode(raw).unwrap();
        assert_eq!(format!("{}-{}", issue.subunit, issue.issuer), DENOM);
        assert_eq!(issue.precision, 6);
        assert_eq!(issue.features, vec![0, 1]);
        assert_eq!(issue.initial_amount, "0");
        Some(Self {
            old,
            new,
            old_env,
            new_env,
            owner: owner.into_string(),
            supply: 0,
        })
    }

    fn new(limit: u128) -> Self {
        Self::start(1000, PRICE, limit).unwrap()
    }

    fn query(&self, msg: Value) -> Value {
        let json = msg.to_string();
        let orig = reference::query(
            self.old.as_ref(),
            self.old_env.clone(),
            upstream::from_json(&json).unwrap(),
        )
        .unwrap();
        let got = port::query(
            self.new.as_ref(),
            self.new_env.clone(),
            cw::from_json(&json).unwrap(),
        )
        .unwrap();
        assert_eq!(orig.as_slice(), got.as_slice(), "{json}");
        cw::from_json(got).unwrap()
    }

    fn call(&mut self, who: &str, msg: Value, funds: Vec<cw::Coin>) -> Option<cw::Response> {
        let json = msg.to_string();
        let payment: Vec<_> = funds
            .iter()
            .map(|c| upstream::coin(c.amount.u128(), &c.denom))
            .collect();
        let a = reference::execute(
            self.old.as_mut(),
            self.old_env.clone(),
            message_info(&upstream::Addr::unchecked(who), &payment),
            upstream::from_json(&json).unwrap(),
        );
        let b = port::execute(
            self.new.as_mut(),
            self.new_env.clone(),
            mock_info(who, &funds),
            cw::from_json(&json).unwrap(),
        );
        if a.is_err() && b.is_err() {
            return None;
        }
        let resp = b.unwrap();
        compare(a.unwrap(), &resp);
        Some(resp)
    }

    fn user(&self, who: &str) -> Value {
        self.query(json!({"get_user_number_of_tickets":{"address":who}}))["tickets"].clone()
    }

    fn phase(&self) -> Value {
        self.query(json!({"get_current_state":{}}))["state"].clone()
    }

    fn set(&mut self, phase: &str) {
        self.call(
            &self.owner.clone(),
            json!({"update_draw_state":{"new_state":phase}}),
            vec![],
        )
        .unwrap();
    }

    fn set_balance(&mut self, who: &str, amount: u128) {
        self.old.querier.0.insert(who.into(), amount);
        self.new
            .querier
            .update_balance(who, cw::coins(amount, DENOM));
        assert_eq!(self.supply, self.old.querier.0.values().sum::<u128>());
    }

    fn buy(&mut self, who: &str, n: u128) -> bool {
        let Some(resp) = self.call(
            who,
            json!({"buy_ticket":{"number_of_tickets":n.to_string()}}),
            cw::coins(n * PRICE, "ucore"),
        ) else {
            return false;
        };
        let (url, raw) = stargate(&resp.messages[0].msg);
        assert_eq!(url, "/coreum.asset.ft.v1.MsgMint");
        let mint = MsgMint::decode(raw).unwrap();
        assert_eq!(mint.sender, "contract1");
        assert_eq!(mint.recipient, who);
        let coin = mint.coin.unwrap();
        assert_eq!(coin.denom, DENOM);
        let minted = coin.amount.parse::<u128>().unwrap();
        assert_eq!(minted, n * UNIT);
        self.supply += minted;
        self.set_balance(who, self.old.querier.0.get(who).unwrap_or(&0) + minted);
        true
    }

    fn burn(&mut self, who: &str, n: u128) -> bool {
        let Some(resp) = self.call(
            who,
            json!({"burn_tickets":{"number_of_tickets":n.to_string()}}),
            cw::coins(n * UNIT, DENOM),
        ) else {
            return false;
        };
        let (url, raw) = stargate(&resp.messages[0].msg);
        assert_eq!(url, "/coreum.asset.ft.v1.MsgBurn");
        let burn = MsgBurn::decode(raw).unwrap();
        assert_eq!(burn.sender, "contract1");
        let coin = burn.coin.unwrap();
        assert_eq!(coin.denom, DENOM);
        let burned = coin.amount.parse::<u128>().unwrap();
        assert_eq!(burned, n * UNIT);
        assert_eq!(
            resp.messages[1].msg,
            cw::CosmosMsg::Bank(cw::BankMsg::Send {
                to_address: who.into(),
                amount: cw::coins(n * PRICE, "ucore")
            })
        );
        self.supply -= burned;
        self.set_balance(who, self.old.querier.0[who] - burned);
        true
    }
}

#[test]
fn contract_instantiation() {
    assert_eq!(Sale::new(10).phase(), "TicketSalesOpen");
}

#[test]
fn buy_tickets() {
    let mut sale = Sale::new(10);
    assert!(sale.buy("alice", 5));
    assert_eq!(sale.user("alice"), "5");
    assert_eq!(
        sale.query(json!({"get_number_of_tickets_sold":{}})),
        json!({"total_tickets":"1000","tickets_sold":"5","tickets_remaining":"995"})
    );
}

#[test]
fn test_ticket_token_balance() {
    let mut sale = Sale::new(1000);
    assert!(sale.buy("alice", 5));
    assert_eq!(sale.old.querier.0["alice"], 5 * UNIT);
    assert_eq!(sale.user("alice"), "5");
}

#[test]
fn test_error_cases() {
    assert!(Sale::start(0, 1_000_000, 10).is_none());
    assert!(Sale::start(1000, 0, 10).is_none());
    let mut sale = Sale::start(1000, 1_000_000, 10).unwrap();
    assert!(sale
        .call(
            "alice",
            json!({"buy_ticket":{"number_of_tickets":"5"}}),
            cw::coins(1000, "ucore")
        )
        .is_none());
    assert!(sale
        .call(
            "alice",
            json!({"update_draw_state":{"new_state":READY}}),
            vec![]
        )
        .is_none());
    assert!(sale
        .call(
            "alice",
            json!({"burn_tickets":{"number_of_tickets":"5"}}),
            vec![]
        )
        .is_none());
}

#[test]
fn test_ticket_burning_edge_cases() {
    let mut sale = Sale::new(1000);
    assert!(sale
        .call(
            "alice",
            json!({"burn_tickets":{"number_of_tickets":"5"}}),
            vec![]
        )
        .is_none());
    assert!(sale.buy("alice", 10));
    assert!(sale
        .call(
            "alice",
            json!({"burn_tickets":{"number_of_tickets":"20"}}),
            vec![]
        )
        .is_none());
    sale.set(READY);
    assert!(sale
        .call(
            "alice",
            json!({"burn_tickets":{"number_of_tickets":"20"}}),
            cw::coins(10 * UNIT, DENOM)
        )
        .is_none());
    assert_eq!(sale.user("alice"), "10");
    assert_eq!(sale.supply, 10 * UNIT);
}

#[test]
fn test_state_transitions() {
    let mut sale = Sale::new(1000);
    assert!(sale.buy("alice", 1000));
    assert_eq!(sale.phase(), "TicketsSoldOutAccumulationInProgress");
    assert!(!sale.buy("bob", 1));
    sale.set("DrawFinished");
    assert_eq!(sale.phase(), "DrawFinished");
}

#[test]
fn test_ticket_purchase_limit() {
    let mut sale = Sale::new(3);
    for count in 1..=3 {
        assert!(sale.buy("alice", 1));
        assert_eq!(sale.user("alice"), count.to_string());
    }
    assert!(!sale.buy("alice", 1));
    assert_eq!(sale.user("alice"), "3");
}

#[test]
fn test_user_limits() {
    let mut sale = Sale::new(100);
    assert!(!sale.buy("alice", 101));
    for user in ["alice", "bob"] {
        assert!(sale.buy(user, 50));
        assert_eq!(sale.user(user), "50");
    }
}

#[test]
fn test_burn_tickets_and_refund() {
    let mut sale = Sale::new(1000);
    assert!(sale.buy("alice", 1000));
    assert_eq!(sale.user("alice"), "1000");
    assert_eq!(sale.supply, 1000 * UNIT);
    sale.set(READY);
    assert!(sale.burn("alice", 1000));
    assert_eq!(sale.user("alice"), "0");
    assert_eq!(sale.supply, 0);
    assert_eq!(sale.phase(), "DrawFinished");
}

#[test]
fn test_multiple_buyers_and_burn() {
    let mut sale = Sale::start(500, PRICE, 1).unwrap();
    for i in 0..500 {
        assert!(sale.buy(&format!("user{i}"), 1));
    }
    assert_eq!(
        sale.query(json!({"get_number_of_tickets_sold":{}}))["tickets_sold"],
        "500"
    );
    assert_eq!(sale.supply, 500 * UNIT);
    sale.set(READY);
    for i in 0..500 {
        assert!(sale.burn(&format!("user{i}"), 1));
    }
    assert_eq!(
        sale.query(json!({"get_total_tickets_burned":{}}))["total_burned"],
        "500"
    );
    assert_eq!(sale.supply, 0);
    assert_eq!(sale.phase(), "DrawFinished");
}

#[test]
fn timestamp_and_owner() {
    let mut sale = Sale::new(10);
    assert!(sale.buy("alice", 2));
    let owner = sale.owner.clone();
    let deadline = sale.new_env.block.time.seconds() + 10;
    let set = json!({"set_undelegation_timestamp":{"timestamp":deadline}});
    assert!(sale.call(&owner, set.clone(), vec![]).is_none());
    sale.set(WAITING);
    assert!(sale.call("alice", set.clone(), vec![]).is_none());
    sale.call(&owner, set, vec![]).unwrap();
    assert!(!sale.burn("alice", 1));
    assert_eq!(sale.phase(), WAITING);
    sale.old_env.block.time = upstream::Timestamp::from_seconds(deadline);
    sale.new_env.block.time = cw::Timestamp::from_seconds(deadline);
    assert!(sale.burn("alice", 1));
    assert_eq!(sale.phase(), READY);
    assert!(sale.burn("alice", 1));
    assert_eq!(sale.phase(), "DrawFinished");
}

#[test]
fn retire_attached_units() {
    use retire_units::retire_units::contract::*;
    let mut deps = mock_dependencies();
    let env = mock_env();
    instantiate(
        deps.as_mut(),
        env.clone(),
        mock_info("admin", &[]),
        cw::from_json(br#"{"denom":"utest-issuer"}"#).unwrap(),
    )
    .unwrap();
    let msg = br#"{"retire":{}}"#;
    assert!(execute(
        deps.as_mut(),
        env.clone(),
        mock_info("alice", &cw::coins(50, "other")),
        cw::from_json(msg).unwrap()
    )
    .is_err());
    for amount in [15, 35] {
        let response = execute(
            deps.as_mut(),
            env.clone(),
            mock_info("alice", &cw::coins(amount, "utest-issuer")),
            cw::from_json(msg).unwrap(),
        )
        .unwrap();
        let (url, raw) = stargate(&response.messages[0].msg);
        assert_eq!(url, "/coreum.asset.ft.v1.MsgBurn");
        let burn = MsgBurn::decode(raw).unwrap();
        assert_eq!(burn.sender, env.contract.address);
        let coin = burn.coin.unwrap();
        assert_eq!(coin.amount, amount.to_string());
        assert_eq!(coin.denom, "utest-issuer");
    }
    let got = query(
        deps.as_ref(),
        env,
        cw::from_json(br#"{"retired":{"address":"alice"}}"#).unwrap(),
    )
    .unwrap();
    assert_eq!(cw::from_json::<cw::Uint128>(got).unwrap().u128(), 50);
}

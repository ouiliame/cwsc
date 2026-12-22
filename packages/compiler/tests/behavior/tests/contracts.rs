// Exercise the public JSON messages. Each wrapper uses the entry points of
// a crate freshly generated from contracts/examples/, including real storage and bank transfers.
use cosmwasm_std::{coin, coins, Addr, Coin, Empty};
use cw_multi_test::{App, AppResponse, Contract, ContractWrapper, Executor};
use serde_json::{json, Value};

struct Fixture {
    app: App,
    address: Addr,
}

impl Fixture {
    fn new(code: impl Contract<Empty> + 'static, msg: Value) -> Self {
        let mut app = App::new(|router, _, storage| {
            router
                .bank
                .init_balance(
                    storage,
                    &Addr::unchecked("alice"),
                    vec![coin(100, "uatom"), coin(50, "uosmo")],
                )
                .unwrap();
        });
        let id = app.store_code(Box::new(code));
        let address = app
            .instantiate_contract(id, Addr::unchecked("owner"), &msg, &[], "test", None)
            .unwrap();
        Self { app, address }
    }

    fn call(&mut self, sender: &str, msg: Value, funds: &[Coin]) -> Result<AppResponse, String> {
        self.app
            .execute_contract(Addr::unchecked(sender), self.address.clone(), &msg, funds)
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
fn counter_defaults_and_owner_reset() {
    use counter::counter::contract::*;
    let mut c = Fixture::new(ContractWrapper::new(execute, instantiate, query), json!({}));
    let count = json!({"count":{}});
    assert_eq!(c.query(count.clone()), 0);
    assert_eq!(c.query(json!({"owner":{}})), "owner");
    assert_eq!(
        c.call("alice", json!({"decrement":{}}), &[]).unwrap_err(),
        "CountIsZeroError"
    );
    c.call("alice", json!({"increment":{}}), &[]).unwrap();
    assert_eq!(c.query(count.clone()), 1);
    assert_eq!(
        c.call("alice", json!({"reset":{"count":42}}), &[])
            .unwrap_err(),
        "Unauthorized"
    );
    assert_eq!(c.query(count.clone()), 1);
    c.call("owner", json!({"reset":{"count":42}}), &[]).unwrap();
    c.call("alice", json!({"decrement":{}}), &[]).unwrap();
    assert_eq!(c.query(count.clone()), 41);
    c.call("owner", json!({"reset":{}}), &[]).unwrap();
    assert_eq!(c.query(count), 0);
}

#[test]
fn counter_explicit_owner() {
    use counter::counter::contract::*;
    let mut c = Fixture::new(
        ContractWrapper::new(execute, instantiate, query),
        json!({"count":7,"owner":"alice"}),
    );
    assert_eq!(c.query(json!({"count":{}})), 7);
    assert_eq!(
        c.call("owner", json!({"reset":{}}), &[]).unwrap_err(),
        "Unauthorized"
    );
    c.call("alice", json!({"reset":{}}), &[]).unwrap();
}

#[test]
fn atomic_swap_returns_one_deposit() {
    use atomic_swap::atomic_swap::contract::*;
    let mut c = Fixture::new(
        ContractWrapper::new(execute, instantiate, query),
        json!({"allowed_denom":"uatom"}),
    );
    let deposit = json!({"deposit":{}});
    let withdraw = json!({"withdraw":{}});
    let funds = coins(37, "uatom");
    let balance = |c: &Fixture| c.app.wrap().query_balance("alice", "uatom").unwrap();
    assert_eq!(
        c.call("alice", deposit.clone(), &[]).unwrap_err(),
        "NotEnoughFunds"
    );
    assert_eq!(
        c.call("alice", deposit.clone(), &coins(1, "uosmo"))
            .unwrap_err(),
        "InvalidDenom"
    );
    assert_eq!(
        c.call(
            "alice",
            deposit.clone(),
            &[coin(2, "uatom"), coin(1, "uosmo")]
        )
        .unwrap_err(),
        "NotEnoughFunds"
    );
    let receipt = c.call("alice", deposit.clone(), &funds).unwrap();
    assert!(receipt.events.iter().any(|e| e.ty == "wasm-swap_initiated"
        && e.attributes
            .iter()
            .any(|a| a.key == "amount" && a.value == "37")));
    assert_eq!(
        c.query(json!({"cache":{}})),
        json!({"sender_address":"alice","deposited_amount":funds[0]})
    );
    assert_eq!(
        c.call("alice", deposit.clone(), &funds).unwrap_err(),
        "DepositPending"
    );
    assert_eq!(
        c.call("alice", withdraw.clone(), &[]).unwrap_err(),
        "Unauthorized"
    );
    assert_eq!(balance(&c), coin(63, "uatom"));
    c.call("owner", withdraw.clone(), &[]).unwrap();
    assert_eq!(balance(&c), coin(100, "uatom"));
    assert_eq!(c.call("owner", withdraw, &[]).unwrap_err(), "NoDeposit");
    c.call("alice", deposit, &funds).unwrap();
}

#[test]
fn cw20_transfers_mint_and_burn() {
    use cw20_token::cw20_token::contract::*;
    let mut c = Fixture::new(
        ContractWrapper::new(execute, instantiate, query),
        json!({"name":"Test","symbol":"TST","decimals":6,"initial_amount":100}),
    );
    let balance = |c: &Fixture, who: &str| c.query(json!({"balance":{"address":who}}));
    let transfer = |amount| json!({"transfer":{"recipient":"alice","amount":amount}});
    let mint = json!({"mint":{"recipient":"alice","amount":5}});
    assert_eq!(balance(&c, "alice"), 0);
    assert_eq!(
        c.call("owner", transfer(0), &[]).unwrap_err(),
        "InvalidZeroAmount"
    );
    assert_eq!(
        c.call("alice", transfer(1), &[]).unwrap_err(),
        "InsufficientFunds"
    );
    c.call("owner", transfer(30), &[]).unwrap();
    c.call("owner", transfer(12), &[]).unwrap();
    c.call("alice", transfer(9), &[]).unwrap();
    assert_eq!(balance(&c, "owner"), 58);
    assert_eq!(balance(&c, "alice"), 42);
    assert_eq!(
        c.call("alice", mint.clone(), &[]).unwrap_err(),
        "Unauthorized"
    );
    c.call("owner", mint, &[]).unwrap();
    assert_eq!(c.query(json!({"token_info":{}}))["total_supply"], 105);
    assert_eq!(
        c.call("alice", json!({"burn":{"amount":48}}), &[])
            .unwrap_err(),
        "InsufficientFunds"
    );
    c.call("alice", json!({"burn":{"amount":10}}), &[]).unwrap();
    assert_eq!(balance(&c, "alice"), 37);
    assert_eq!(c.query(json!({"token_info":{}}))["total_supply"], 95);
}

#[test]
fn cw721_ownership_and_burn() {
    use cw721_nft::cw721_nft::contract::*;
    let mut c = Fixture::new(
        ContractWrapper::new(execute, instantiate, query),
        json!({"name":"Test","symbol":"NFT"}),
    );
    let count = json!({"num_tokens":{}});
    let mint = json!({"mint":{"token_id":"one","owner":"alice","token_uri":"ipfs://one"}});
    let transfer = json!({"transfer_nft":{"token_id":"one","recipient":"bob"}});
    let burn = json!({"burn":{"token_id":"one"}});
    let owner = json!({"owner_of":{"token_id":"one"}});
    assert_eq!(
        c.call("alice", mint.clone(), &[]).unwrap_err(),
        "Unauthorized"
    );
    c.call("owner", mint.clone(), &[]).unwrap();
    assert_eq!(c.call("owner", mint, &[]).unwrap_err(), "AlreadyMinted");
    assert_eq!(c.query(count.clone()), 1);
    assert_eq!(
        c.call("owner", transfer.clone(), &[]).unwrap_err(),
        "Unauthorized"
    );
    c.call("alice", transfer, &[]).unwrap();
    assert_eq!(
        c.query(owner.clone()),
        json!({"owner":"bob","token_uri":"ipfs://one"})
    );
    assert_eq!(
        c.call("alice", burn.clone(), &[]).unwrap_err(),
        "Unauthorized"
    );
    c.call("bob", burn.clone(), &[]).unwrap();
    assert_eq!(c.query(count), 0);
    assert!(c
        .app
        .wrap()
        .query_wasm_smart::<Value>(&c.address, &owner)
        .is_err());
    assert_eq!(c.call("bob", burn, &[]).unwrap_err(), "TokenNotFound");
}

#[test]
fn inherited_handlers_and_overrides_share_storage() {
    use inheritance::inheritance::contract::*;
    let mut c = Fixture::new(ContractWrapper::new(execute, instantiate, query), json!({}));
    let value = json!({"base_value":{}});
    assert_eq!(c.query(value.clone()), 10);
    let reset = json!({"reset":{}});
    assert_eq!(c.call("alice", reset.clone(), &[]).unwrap_err(), "NoCalls");
    let tx = c.call("alice", json!({"advance":{}}), &[]).unwrap();
    assert!(tx.events.iter().any(|e| e.ty == "wasm-advanced"
        && e.attributes
            .iter()
            .any(|a| a.key == "by" && a.value == "alice")
        && e.attributes
            .iter()
            .any(|a| a.key == "value" && a.value == "12")));
    assert_eq!(c.query(value.clone()), 12);
    c.call("alice", json!({"ping":{}}), &[]).unwrap();
    assert_eq!(c.call("bob", reset.clone(), &[]).unwrap_err(), "NoCalls");
    c.call("alice", reset, &[]).unwrap();
    assert_eq!(c.query(value), 10);
    assert_eq!(c.query(json!({"extra":{}})), 1);
}

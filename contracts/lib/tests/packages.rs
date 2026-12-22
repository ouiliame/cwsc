// All calls cross the generated JSON boundary. No direct storage access.
use cosmwasm_std::{coins, Addr, Empty};
use cw_multi_test::{App, Contract, ContractWrapper, Executor};
use serde_json::{json, Value};

macro_rules! instance {
    ($name:ident, $msg:expr, $deposit:expr) => {{
        use $name::$name::contract;
        Fixture::new(
            Box::new(ContractWrapper::new(
                contract::execute,
                contract::instantiate,
                contract::query,
            )),
            $msg,
            $deposit,
        )
    }};
    ($name:ident) => {
        instance!($name, json!({}), 0)
    };
}

struct Fixture {
    app: App,
    addr: Addr,
}

impl Fixture {
    fn new(code: Box<dyn Contract<Empty>>, msg: Value, deposit: u128) -> Self {
        let alice = Addr::unchecked("alice");
        let mut app = App::new(|router, _, storage| {
            router
                .bank
                .init_balance(storage, &alice, coins(1000, "upaper"))
                .unwrap();
        });
        app.update_block(|b| b.height = 10);
        let id = app.store_code(code);
        let funds = if deposit == 0 {
            vec![]
        } else {
            coins(deposit, "upaper")
        };
        let addr = app
            .instantiate_contract(id, alice, &msg, &funds, "library example", None)
            .unwrap();
        Self { app, addr }
    }

    fn query(&self, msg: Value) -> Value {
        self.app.wrap().query_wasm_smart(&self.addr, &msg).unwrap()
    }

    fn call(&mut self, sender: &str, msg: Value) -> Result<(), String> {
        self.app
            .execute_contract(Addr::unchecked(sender), self.addr.clone(), &msg, &[])
            .map(|_| ())
            .map_err(|e| e.root_cause().to_string())
    }

    fn balance(&self, account: &str) -> u128 {
        self.app
            .wrap()
            .query_balance(account, "upaper")
            .unwrap()
            .amount
            .u128()
    }
}

mod ownership {
    use super::*;

    #[test]
    fn only_the_nominee_can_accept() {
        let mut f = instance!(owned_meter);
        assert_eq!(f.query(json!({"reading":{}})), 0);
        f.call("alice", json!({"propose":{"account":"bobby"}}))
            .unwrap();
        assert_eq!(
            f.call("eve", json!({"accept":{}})).unwrap_err(),
            "NomineeOnly"
        );
        assert_eq!(f.query(json!({"owner":{}})), "alice");
        f.call("bobby", json!({"accept":{}})).unwrap();
        assert_eq!(f.query(json!({"pending":{}})), false);
        let reset = json!({"reset":{"value":42}});
        assert_eq!(f.call("alice", reset.clone()).unwrap_err(), "OwnerOnly");
        f.call("bobby", reset).unwrap();
        assert_eq!(f.query(json!({"reading":{}})), 42);
    }

    #[test]
    fn cancellation_invalidates_the_offer() {
        let mut f = instance!(owned_meter);
        f.call("alice", json!({"propose":{"account":"bobby"}}))
            .unwrap();
        f.call("alice", json!({"cancel":{}})).unwrap();
        assert_eq!(
            f.call("bobby", json!({"accept":{}})).unwrap_err(),
            "NoOffer"
        );
    }
}

mod pausable {
    use super::*;

    #[test]
    fn pause_preserves_the_count_and_queries() {
        let mut f = instance!(printing_press);
        assert_eq!(f.query(json!({"copies":{}})), "0");
        f.call("eve", json!({"print":{}})).unwrap();
        assert_eq!(f.call("eve", json!({"pause":{}})).unwrap_err(), "OwnerOnly");
        f.call("alice", json!({"pause":{}})).unwrap();
        assert_eq!(f.call("alice", json!({"print":{}})).unwrap_err(), "Paused");
        assert_eq!(f.query(json!({"copies":{}})), "1");
        f.call("alice", json!({"resume":{}})).unwrap();
        f.call("eve", json!({"print":{}})).unwrap();
        assert_eq!(f.query(json!({"copies":{}})), "2");
    }
}

mod access_roles {
    use super::*;

    #[test]
    fn roles_are_independent_and_revocable() {
        let mut f = instance!(bulletin);
        assert_eq!(f.query(json!({"headline":{}})), "");
        let grant = json!({"grant":{"account":"eve","role":"editor"}});
        assert_eq!(f.call("eve", grant.clone()).unwrap_err(), "OwnerOnly");
        f.call("alice", grant).unwrap();
        f.call(
            "alice",
            json!({"grant":{"account":"eve","role":"reviewer"}}),
        )
        .unwrap();
        let write = json!({"write":{"text":"First edition"}});
        f.call("eve", write.clone()).unwrap();
        f.call("alice", json!({"revoke":{"account":"eve","role":"editor"}}))
            .unwrap();
        assert_eq!(f.call("eve", write).unwrap_err(), "MissingRole");
        assert_eq!(f.query(json!({"headline":{}})), "First edition");
        assert_eq!(
            f.query(json!({"has_role":{"account":"eve","role":"reviewer"}})),
            true
        );
    }
}

mod allowance {
    use super::*;

    #[test]
    fn spending_is_scoped_to_the_delegate() {
        let mut f = instance!(print_budget);
        f.call(
            "alice",
            json!({"increase_allowance":{"spender":"eve","amount":"7"}}),
        )
        .unwrap();
        let print = json!({"print":{"owner":"alice","pages":"4"}});
        assert_eq!(
            f.call("bobby", print.clone()).unwrap_err(),
            "InsufficientAllowance"
        );
        f.call("eve", print.clone()).unwrap();
        assert_eq!(f.call("eve", print).unwrap_err(), "InsufficientAllowance");
        let q = json!({"allowance":{"owner":"alice","spender":"eve"}});
        assert_eq!(f.query(q.clone()), "3");
        f.call(
            "alice",
            json!({"decrease_allowance":{"spender":"eve","amount":"8"}}),
        )
        .unwrap();
        assert_eq!(f.query(q), "0");
    }
}

mod cw20_base {
    use super::*;

    fn token() -> Fixture {
        let mut f = instance!(
            tickets,
            json!({"name":"Tickets","symbol":"TIX","decimals":0}),
            0
        );
        let mint = json!({"mint":{"recipient":"alice","amount":"30"}});
        assert_eq!(f.call("eve", mint.clone()).unwrap_err(), "MinterOnly");
        f.call("alice", mint).unwrap();
        f
    }

    #[test]
    fn failed_debit_restores_the_allowance() {
        let mut f = token();
        f.call(
            "alice",
            json!({"increase_allowance":{"spender":"eve","amount":"40"}}),
        )
        .unwrap();
        let spend =
            |amount| json!({"transfer_from":{"owner":"alice","recipient":"bobby","amount":amount}});
        assert_eq!(
            f.call("eve", spend("35")).unwrap_err(),
            "InsufficientBalance"
        );
        f.call("eve", spend("12")).unwrap();
        assert_eq!(
            f.query(json!({"allowance":{"owner":"alice","spender":"eve"}})),
            "28"
        );
        assert_eq!(
            f.query(json!({"balance":{"address":"bobby"}}))["balance"],
            "12"
        );
        f.call("bobby", json!({"burn":{"amount":"2"}})).unwrap();
        assert_eq!(f.query(json!({"issued":{}})), "28");
    }

    #[test]
    fn rejected_receiver_rolls_back_the_transfer() {
        let mut f = token();
        f.call(
            "alice",
            json!({"transfer":{"recipient":"eve","amount":"7"}}),
        )
        .unwrap();
        assert!(f
            .call(
                "eve",
                json!({"send":{"contract":"missing","amount":"4","msg":"e30="}})
            )
            .is_err());
        assert_eq!(
            f.query(json!({"balance":{"address":"eve"}}))["balance"],
            "7"
        );
        assert_eq!(
            f.query(json!({"balance":{"address":"missing"}}))["balance"],
            "0"
        );
    }
}

mod cw721_base {
    use super::*;

    #[test]
    fn transfer_preserves_metadata_and_changes_burn_authority() {
        let mut f = instance!(print_collection, json!({"name":"Prints","symbol":"INK"}), 0);
        let mint = json!({"mint":{"token_id":"1","owner":"alice","token_uri":"ipfs-example"}});
        f.call("alice", mint.clone()).unwrap();
        assert_eq!(f.call("alice", mint).unwrap_err(), "AlreadyMinted");
        f.call(
            "alice",
            json!({"transfer_nft":{"recipient":"eve","token_id":"1"}}),
        )
        .unwrap();
        assert_eq!(f.query(json!({"uri":{"token_id":"1"}})), "ipfs-example");
        let burn = json!({"burn":{"token_id":"1"}});
        assert_eq!(f.call("alice", burn.clone()).unwrap_err(), "OwnerOnly");
        f.call("eve", burn).unwrap();
        assert_eq!(f.query(json!({"num_tokens":{}})), 0);
    }
}

mod escrow {
    use super::*;

    fn order() -> Fixture {
        instance!(
            print_order,
            json!({"recipient":"printer","arbiter":"arbiter","deadline":15}),
            60
        )
    }

    #[test]
    fn only_the_arbiter_can_release_once() {
        let mut f = order();
        let send = json!({"release":{}});
        assert_eq!(f.call("alice", send.clone()).unwrap_err(), "Unauthorized");
        f.call("arbiter", send.clone()).unwrap();
        assert_eq!(f.balance("printer"), 60);
        assert_eq!(f.call("arbiter", send).unwrap_err(), "Closed");
    }

    #[test]
    fn refund_opens_at_the_deadline() {
        let mut f = order();
        let refund = json!({"refund":{}});
        assert_eq!(f.call("alice", refund.clone()).unwrap_err(), "TooEarly");
        f.app.update_block(|b| b.height = 15);
        assert_eq!(
            f.call("arbiter", json!({"release":{}})).unwrap_err(),
            "Expired"
        );
        f.call("alice", refund).unwrap();
        assert_eq!(f.balance("alice"), 1000);
        assert_eq!(f.query(json!({"closed":{}})), true);
    }
}

mod vesting {
    use super::*;

    #[test]
    fn only_the_beneficiary_can_claim_at_the_cliff() {
        let mut f = instance!(grant, json!({"beneficiary":"eve","cliff":11}), 97);
        let claim = json!({"claim":{}});
        let q = json!({"claimable":{}});
        assert_eq!(f.query(q.clone()), "0");
        assert_eq!(f.call("eve", claim.clone()).unwrap_err(), "TooEarly");
        f.app.update_block(|b| b.height = 11);
        assert_eq!(f.query(q.clone()), "97");
        assert_eq!(
            f.call("alice", claim.clone()).unwrap_err(),
            "BeneficiaryOnly"
        );
        f.call("eve", claim.clone()).unwrap();
        assert_eq!(f.balance("eve"), 97);
        assert_eq!(f.query(q), "0");
        assert_eq!(f.call("eve", claim).unwrap_err(), "AlreadyClaimed");
    }
}

mod splitter {
    use super::*;

    #[test]
    fn second_recipient_gets_all_rounding_remainders() {
        let mut f = instance!(
            royalties,
            json!({"first":"artist","second":"printer","bps":"2500"}),
            0
        );
        assert_eq!(f.query(json!({"preview":{"amount":"11"}})), "2");
        for n in [11, 1] {
            f.app
                .execute_contract(
                    Addr::unchecked("alice"),
                    f.addr.clone(),
                    &json!({"split":{}}),
                    &coins(n, "upaper"),
                )
                .unwrap();
        }
        assert_eq!(f.balance("artist"), 2);
        assert_eq!(f.balance("printer"), 10);
        assert_eq!(f.balance(f.addr.as_str()), 0);
    }
}

mod math {
    use super::*;

    #[test]
    fn exact_quotients_and_wide_products() {
        let f = instance!(paper_stock);
        assert_eq!(f.query(json!({"reams":{"sheets":"501"}})), "2");
        assert_eq!(f.query(json!({"reams":{"sheets":"500"}})), "1");
        let max = u128::MAX.to_string();
        assert_eq!(f.query(json!({"floor":{"value":max,"n":max,"d":max}})), max);
    }

    #[test]
    fn zero_divisor_and_result_overflow_return_errors() {
        let f = instance!(paper_stock);
        for d in ["0", "1"] {
            let q = json!({"floor":{"value":u128::MAX.to_string(),"n":"2","d":d}});
            assert!(f.app.wrap().query_wasm_smart::<Value>(&f.addr, &q).is_err());
        }
    }
}

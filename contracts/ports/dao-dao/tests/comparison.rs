// Copyright 2022 DAO DAO. BSD-3-Clause, see LICENSE.
// Adapted from the core, voting-cw4 and proposal-single tests at
// https://github.com/DA0-DA0/dao-contracts/tree/92c44e593e6a0677a437e028514ce207efbd4d66/contracts
// Group cases adapted from cw4-group 1.1.2, Apache-2.0, see LICENSE-cw-plus.
// https://github.com/CosmWasm/cw-plus/tree/d33824679d5b91ca0b4615a8dede7e0028947486/contracts/cw4-group
use cosmwasm_std::{coins, to_json_binary, Addr};
use cw4_group::contract as rust_group;
use cw_multi_test::{App, ContractWrapper, Executor};
use dao_core::dao_core::contract as core;
use dao_dao_core::contract as rust_core;
use dao_proposal_single::contract as rust_single;
use dao_voting_cw4::contract as rust_voting;
use group_voting::group_voting::contract as voting;
use member_group::member_group::contract as group;
use serde_json::{json, Value};
use single_choice::single_choice::contract as single;

const CORE: &str = "contract0";
const VOTING: &str = "contract1";
const GROUP: &str = "contract2";
const SINGLE: &str = "contract3";

macro_rules! wrapper {
    ($c:ident) => {
        ContractWrapper::new($c::execute, $c::instantiate, $c::query)
    };
}
macro_rules! module {
    ($c:ident) => {
        Box::new(wrapper!($c).with_reply($c::reply))
    };
}

// Store in the same order as session.ts. Run all calls against independent
// apps so that a matching response cannot come from shared contract state.
struct Worlds(Vec<(&'static str, App)>);

fn code(port: bool, port_group: bool) -> App {
    let mut app = App::new(|router, _, storage| {
        router
            .bank
            .init_balance(storage, &Addr::unchecked("creator"), coins(100, "ujuno"))
            .unwrap();
    });
    app.update_block(|b| b.height = 100);
    if port {
        app.store_code(module!(single));
        app.store_code(module!(core));
        app.store_code(module!(voting));
    } else {
        app.store_code(module!(rust_single));
        app.store_code(module!(rust_core));
        app.store_code(module!(rust_voting));
    }
    if port_group {
        app.store_code(Box::new(wrapper!(group)));
    } else {
        app.store_code(Box::new(wrapper!(rust_group)));
    }
    app
}

fn wasm(address: &str, msg: Value) -> Value {
    json!({"wasm":{"execute":{"contract_addr":address, "funds":[], "msg":to_json_binary(&msg).unwrap()}}})
}

fn bank(amount: u64) -> Value {
    json!({"bank":{"send":{"to_address":"recipient","amount":coins(amount.into(),"ujuno")}}})
}

fn config() -> Value {
    json!({
        "threshold":{"absolute_percentage":{"percentage":{"majority":{}}}},
        "max_voting_period":{"height":10}, "only_members_execute":true,
        "allow_revoting":false, "pre_propose_info":{"anyone_may_propose":{}},
        "close_proposal_on_execution_failure":false
    })
}

fn members() -> Value {
    json!([{"addr":"alice","weight":2},{"addr":"bob","weight":1}])
}

fn new_group(initial: Value) -> Value {
    json!({"group_contract":{"new":{"cw4_group_code_id":4,"initial_members":initial}}})
}

fn init(settings: Value, initial: Value) -> Value {
    json!({
        "name":"Workshop","description":"Member decisions","automatically_add_cw20s":false,
        "automatically_add_cw721s":false,"dao_uri":"ipfs://workshop",
        "voting_module_instantiate_info":{"code_id":3,"label":"voting","admin":{"core_module":{}},
            "msg":to_json_binary(&new_group(initial)).unwrap()},
        "proposal_modules_instantiate_info":[{"code_id":1,"label":"proposals","admin":{"core_module":{}},
            "msg":to_json_binary(&settings).unwrap()}]
    })
}

impl Worlds {
    fn empty() -> Self {
        Self(vec![
            ("DAO DAO", code(false, false)),
            ("port with cw4-group", code(true, false)),
            ("CWScript", code(true, true)),
        ])
    }

    fn create(&mut self, code_id: u64, msg: Value, expected: Option<&str>) {
        for (name, app) in &mut self.0 {
            let result = app.instantiate_contract(
                code_id,
                Addr::unchecked("creator"),
                &msg,
                &[],
                "test",
                None,
            );
            if let Some(address) = expected {
                assert_eq!(
                    result.unwrap_or_else(|err| panic!("{name}: {err:#}")),
                    address
                );
            } else {
                assert!(result.is_err(), "{name} unexpectedly accepted {msg}");
            }
        }
    }

    fn start(msg: Value) -> Self {
        let mut w = Self::empty();
        w.create(2, msg, Some(CORE));
        assert_eq!(w.q(CORE, json!({"voting_module":{}})), VOTING);
        assert_eq!(w.q(VOTING, json!({"group_contract":{}})), GROUP);
        assert_eq!(
            w.q(CORE, json!({"proposal_modules":{}})),
            json!([{"address":SINGLE,"prefix":"A","status":"enabled"}])
        );
        assert_eq!(w.q(SINGLE, json!({"dao":{}})), CORE);
        assert_eq!(w.q(VOTING, json!({"dao":{}})), CORE);
        assert_eq!(w.q(GROUP, json!({"admin":{}})), json!({"admin":CORE}));
        for (_, app) in &w.0 {
            for address in [VOTING, GROUP, SINGLE] {
                assert_eq!(
                    app.wrap()
                        .query_wasm_contract_info(address)
                        .unwrap()
                        .admin
                        .as_deref(),
                    Some(CORE)
                );
            }
        }
        w.advance(1);
        w
    }

    fn dao() -> Self {
        Self::start(init(config(), members()))
    }

    // Compare complete JSON values, including optional fields and numeric strings.
    #[track_caller]
    fn q(&self, address: &str, msg: Value) -> Value {
        let mut reference = None;
        for (name, app) in &self.0 {
            let result: Value = app
                .wrap()
                .query_wasm_smart(address, &msg)
                .unwrap_or_else(|err| panic!("{name} {address} {msg}: {err}"));
            if let Some(original) = &reference {
                assert_eq!(&result, original, "{name} {address} {msg}");
            } else {
                reference = Some(result);
            }
        }
        reference.unwrap()
    }

    #[track_caller]
    fn send(&mut self, who: &str, address: &str, msg: Value, ok: bool) {
        for (name, app) in &mut self.0 {
            let res =
                app.execute_contract(Addr::unchecked(who), Addr::unchecked(address), &msg, &[]);
            assert_eq!(res.is_ok(), ok, "{name} {who} -> {address} {msg}: {res:?}");
        }
    }

    fn advance(&mut self, n: u64) {
        for (_, app) in &mut self.0 {
            app.update_block(|b| {
                b.height += n;
                b.time = b.time.plus_seconds(n * 5);
            });
        }
    }

    fn propose(&mut self, msgs: Value) -> u64 {
        let id = self
            .q(SINGLE, json!({"next_proposal_id":{}}))
            .as_u64()
            .unwrap();
        self.send(
            "bob",
            SINGLE,
            json!({"propose":{"title":"title","description":"description","msgs":msgs}}),
            true,
        );
        assert_eq!(self.q(SINGLE, json!({"proposal_count":{}})), id);
        id
    }

    fn proposal(&self, id: u64) -> Value {
        let v = self.q(SINGLE, json!({"proposal":{"proposal_id":id}}));
        assert_eq!(v["id"], id);
        v["proposal"].clone()
    }

    fn vote(&mut self, voter: &str, id: u64, vote: &str, ok: bool) {
        self.send(
            voter,
            SINGLE,
            json!({"vote":{"proposal_id":id,"vote":vote}}),
            ok,
        );
    }

    fn execute(&mut self, who: &str, id: u64, ok: bool) {
        self.send(who, SINGLE, json!({"execute":{"proposal_id":id}}), ok);
    }

    fn close(&mut self, id: u64, ok: bool) {
        self.send("guest", SINGLE, json!({"close":{"proposal_id":id}}), ok);
    }

    fn item(&self, key: &str) -> Value {
        self.q(CORE, json!({"get_item":{"key":key}}))["item"].clone()
    }
}

#[test]
fn membership_change_and_passthrough_voting_queries() {
    let mut w = Worlds::dao();
    assert_eq!(w.q(CORE, json!({"admin":{}})), CORE);
    assert_eq!(
        w.q(CORE, json!({"total_power_at_height":{"height":100}}))["power"],
        "0"
    );
    let change = json!({"update_members":{"add":[{"addr":"carol","weight":5}],"remove":["alice"]}});
    let actions = json!([wasm(GROUP, change.clone())]);
    let a = w.propose(actions.clone());
    let set = json!({"set_item":{"key":"meeting","value":"Tuesday"}});
    let b = w.propose(json!([wasm(CORE, set.clone())]));
    assert_eq!(w.proposal(a)["msgs"], actions);
    assert_eq!(w.proposal(b)["total_power"], "3");
    w.send("alice", GROUP, change, false);
    w.send("alice", CORE, set, false);
    w.send(
        "alice",
        CORE,
        json!({"execute_proposal_hook":{"msgs":actions}}),
        false,
    );
    w.send(
        "alice",
        CORE,
        json!({"execute_admin_msgs":{"msgs":actions}}),
        false,
    );
    w.execute("bob", a, false);
    w.vote("alice", a, "yes", true);
    w.vote("alice", a, "no", false);
    w.execute("carol", a, false);
    w.execute("bob", a, true);
    w.execute("bob", a, false);
    w.vote("bob", a, "no", true);
    assert_eq!(w.proposal(a)["status"], "executed");
    assert_eq!(
        w.q(CORE, json!({"total_power_at_height":{}})),
        json!({"power":"6","height":101})
    );
    assert_eq!(
        w.q(CORE, json!({"total_power_at_height":{"height":101}})),
        json!({"power":"3","height":101})
    );
    w.advance(1);
    for (address, before, after) in [("alice", "2", "0"), ("bob", "1", "1"), ("carol", "0", "5")] {
        for (height, power) in [(101, before), (102, after)] {
            assert_eq!(
                w.q(
                    CORE,
                    json!({"voting_power_at_height":{"address":address,"height":height}})
                ),
                json!({"power":power,"height":height})
            );
        }
    }
    let c = w.propose(json!([]));
    assert_eq!(w.proposal(c)["total_power"], "6");
    w.vote("carol", b, "yes", false);
    w.vote("alice", c, "yes", false);
    w.vote("alice", b, "yes", true);
    assert_eq!(w.item("meeting"), Value::Null);
    w.execute("carol", b, false);
    w.execute("alice", b, true);
    assert_eq!(w.item("meeting"), "Tuesday");
    w.vote("carol", c, "no", true);
    assert_eq!(w.proposal(c)["status"], "rejected");
    w.execute("carol", c, false);
    w.advance(10);
    w.close(c, true);
    assert_eq!(w.proposal(c)["status"], "closed");
    w.close(c, false);
}

#[test]
fn test_instantiate_with_zero_gov_modules_and_submessage_failure() {
    let mut w = Worlds::empty();
    let mut msg = init(config(), members());
    msg["proposal_modules_instantiate_info"] = json!([]);
    w.create(2, msg, None);
    for invalid in [
        json!([]),
        json!([{"addr":"alice","weight":0}]),
        json!([{"addr":"a","weight":1}]),
        json!([{"addr":"alice","weight":1},{"addr":"alice","weight":1}]),
        json!([{"addr":"alice","weight":1},{"addr":"alice","weight":2}]),
        json!([{"addr":"alice","weight":u64::MAX},{"addr":"bob","weight":1}]),
    ] {
        w.create(2, init(config(), invalid), None);
    }
    let mut msg = init(config(), members());
    msg["initial_items"] = json!([{"key":"same","value":"one"},{"key":"same","value":"two"}]);
    w.create(2, msg, None);
    let mut msg = init(config(), members());
    msg["initial_actions"] = json!([bank(1)]);
    w.create(2, msg, None);
    // Failed nested instantiations must not consume addresses or leave state.
    w.create(2, init(config(), members()), Some(CORE));
}

#[test]
fn test_instantiate_existing_contract_and_power_at_height() {
    let mut w = Worlds::empty();
    w.create(4, json!({"members":[],"admin":"creator"}), Some(CORE));
    let existing = json!({"group_contract":{"existing":{"address":CORE}}});
    w.create(3, existing.clone(), None);
    w.send(
        "creator",
        CORE,
        json!({"update_members":{"add":members(),"remove":[]}}),
        true,
    );
    w.create(3, existing, Some(VOTING));
    w.advance(1);
    for weight in [4, 7] {
        w.send(
            "creator",
            CORE,
            json!({"update_members":{"add":[{"addr":"alice","weight":weight}],"remove":[]}}),
            true,
        );
        assert_eq!(
            w.q(
                VOTING,
                json!({"voting_power_at_height":{"address":"alice","height":101}})
            )["power"],
            "2"
        );
        assert_eq!(
            w.q(
                VOTING,
                json!({"voting_power_at_height":{"address":"alice"}})
            )["power"],
            weight.to_string()
        );
    }
    w.advance(1);
    assert_eq!(
        w.q(VOTING, json!({"total_power_at_height":{"height":102}}))["power"],
        "8"
    );
    w.send(
        "creator",
        CORE,
        json!({"update_members":{"add":[{"addr":"alice","weight":0}],"remove":[]}}),
        true,
    );
    assert_eq!(
        w.q(CORE, json!({"member":{"addr":"alice"}})),
        json!({"weight":0})
    );
    assert_eq!(
        w.q(
            VOTING,
            json!({"voting_power_at_height":{"address":"alice"}})
        )["power"],
        "0"
    );
    assert_eq!(
        w.q(
            VOTING,
            json!({"voting_power_at_height":{"address":"carol"}})
        )["power"],
        "0"
    );
}

#[test]
fn duplicate_members_execution_and_add_and_remove_same_member() {
    let mut w = Worlds::empty();
    w.create(
        4,
        json!({"admin":"creator","members":members()}),
        Some(CORE),
    );
    w.advance(1);
    w.send("creator",CORE,json!({"update_members":{"add":[{"addr":"bob","weight":2},{"addr":"bob","weight":3}],"remove":[]}}),false);
    w.send(
        "creator",
        CORE,
        json!({"update_members":{"add":[{"addr":"alice","weight":u64::MAX}],"remove":[]}}),
        false,
    );
    assert_eq!(w.q(CORE, json!({"total_weight":{}}))["weight"], 3);
    w.send("creator",CORE,json!({"update_members":{"add":[{"addr":"carol","weight":1},{"addr":"bob","weight":2}],"remove":["bob","missing"]}}),true);
    assert_eq!(
        w.q(CORE, json!({"member":{"addr":"bob"}})),
        json!({"weight":null})
    );
    assert_eq!(
        w.q(CORE, json!({"member":{"addr":"bob","at_height":101}})),
        json!({"weight":1})
    );
    assert_eq!(
        w.q(
            CORE,
            json!({"list_members":{"start_after":"alice","limit":1}})
        ),
        json!({"members":[{"addr":"carol","weight":1}]})
    );
    w.send(
        "alice",
        CORE,
        json!({"update_admin":{"admin":"alice"}}),
        false,
    );
    w.send(
        "creator",
        CORE,
        json!({"update_admin":{"admin":null}}),
        true,
    );
    w.send(
        "creator",
        CORE,
        json!({"update_members":{"add":[],"remove":["alice"]}}),
        false,
    );
}

#[test]
fn test_admin_nomination_and_pause() {
    let mut msg = init(config(), members());
    msg["admin"] = json!("creator");
    let mut w = Worlds::start(msg);
    let nominate = json!({"nominate_admin":{"admin":"alice"}});
    w.send("bob", CORE, nominate.clone(), false);
    w.send("creator", CORE, nominate.clone(), true);
    w.send("creator", CORE, nominate.clone(), false);
    w.send("bob", CORE, json!({"accept_admin_nomination":{}}), false);
    w.send(
        "creator",
        CORE,
        json!({"withdraw_admin_nomination":{}}),
        true,
    );
    w.send("creator", CORE, nominate, true);
    assert_eq!(
        w.q(CORE, json!({"admin_nomination":{}})),
        json!({"nomination":"alice"})
    );
    w.send("alice", CORE, json!({"accept_admin_nomination":{}}), true);
    assert_eq!(w.q(CORE, json!({"admin":{}})), "alice");
    let pause = json!({"pause":{"duration":{"height":2}}});
    w.send("alice", CORE, pause.clone(), false);
    let batch = json!({"execute_admin_msgs":{"msgs":[wasm(CORE,pause)]}});
    w.send("alice", CORE, batch.clone(), true);
    assert_eq!(
        w.q(CORE, json!({"pause_info":{}})),
        json!({"paused":{"expiration":{"at_height":103}}})
    );
    w.send("creator", CORE, json!({"unpause":{}}), false);
    w.send("alice", CORE, json!({"unpause":{}}), true);
    w.send("alice", CORE, batch, true);
    let id = w.propose(json!([wasm(
        CORE,
        json!({"set_item":{"key":"ready","value":"yes"}})
    )]));
    w.vote("alice", id, "yes", true);
    w.execute("alice", id, false);
    w.advance(2);
    assert_eq!(w.q(CORE, json!({"pause_info":{}})), json!({"unpaused":{}}));
    w.execute("alice", id, true);
    assert_eq!(w.item("ready"), "yes");
    w.send("alice", CORE, json!({"nominate_admin":{}}), true);
    assert_eq!(w.q(CORE, json!({"admin":{}})), CORE);
}

#[test]
fn test_initial_actions_list_items_and_update_config() {
    let mut msg = init(config(), members());
    msg["initial_items"] = json!([{"key":"first","value":"a"},{"key":"second","value":"b"}]);
    msg["initial_actions"] = json!([wasm(CORE, json!({"set_item":{"key":"third","value":"c"}}))]);
    let mut w = Worlds::start(msg.clone());
    assert_eq!(
        w.q(CORE, json!({"initial_actions":{}})),
        msg["initial_actions"]
    );
    assert_eq!(
        w.q(CORE, json!({"list_items":{}})),
        json!([["third", "c"], ["second", "b"], ["first", "a"]])
    );
    assert_eq!(
        w.q(
            CORE,
            json!({"list_items":{"start_after":"third","limit":1}})
        ),
        json!([["second", "b"]])
    );
    assert_eq!(
        w.q(CORE, json!({"proposal_module_count":{}})),
        json!({"active_proposal_module_count":1,"total_proposal_module_count":1})
    );
    assert_eq!(
        w.q(
            CORE,
            json!({"active_proposal_modules":{"start_after":SINGLE}})
        ),
        json!([])
    );
    assert_eq!(
        w.q(CORE, json!({"dao_u_r_i":{}})),
        json!({"dao_uri":"ipfs://workshop"})
    );
    let mut cfg = w.q(CORE, json!({"config":{}}));
    cfg["name"] = json!("Workshop committee");
    let update = json!({"update_config":{"config":cfg}});
    w.send("alice", CORE, update.clone(), false);
    let id = w.propose(json!([
        wasm(CORE, update),
        wasm(CORE, json!({"remove_item":{"key":"second"}}))
    ]));
    w.vote("alice", id, "yes", true);
    w.execute("alice", id, true);
    assert_eq!(w.item("second"), Value::Null);
    assert_eq!(w.q(CORE, json!({"config":{}})), cfg);
}

#[test]
fn test_contract_info_and_dump_state() {
    let w = Worlds::dao();
    for (addr, original, port) in [
        (CORE, "dao-dao-core", "dao-core"),
        (VOTING, "dao-voting-cw4", "group-voting"),
        (SINGLE, "dao-proposal-single", "single-choice"),
    ] {
        for (name, app) in &w.0 {
            let info: Value = app
                .wrap()
                .query_wasm_smart(addr, &json!({"info":{}}))
                .unwrap();
            let version = if *name == "DAO DAO" {
                json!({"contract":format!("crates.io:{original}"),"version":"2.7.1"})
            } else {
                json!({"contract":format!("cwscript:{port}"),"version":"0.1.0"})
            };
            assert_eq!(info, json!({"info":version}));
        }
    }
    let mut dumps = vec![];
    for (_, app) in &w.0 {
        let mut dump: Value = app
            .wrap()
            .query_wasm_smart(CORE, &json!({"dump_state":{}}))
            .unwrap();
        let info: Value = app
            .wrap()
            .query_wasm_smart(CORE, &json!({"info":{}}))
            .unwrap();
        assert_eq!(dump["version"], info["info"]);
        dump.as_object_mut().unwrap().remove("version");
        dumps.push(dump);
    }
    assert!(dumps.windows(2).all(|d| d[0] == d[1]));
}

#[test]
fn test_simple_proposal_cw4_voting_and_auto_vote() {
    let mut cfg = config();
    cfg["threshold"] =
        json!({"threshold_quorum":{"threshold":{"percent":"0.15"},"quorum":{"majority":{}}}});
    cfg["max_voting_period"] = json!({"time":604800});
    let mut w = Worlds::start(init(cfg.clone(), json!([{"addr":"bob","weight":1}])));
    assert_eq!(w.q(SINGLE, json!({"proposal_count":{}})), 0);
    assert_eq!(
        w.q(SINGLE, json!({"proposal_creation_policy":{}})),
        json!({"anyone":{}})
    );
    let id = w.propose(json!([]));
    let empty = json!({"yes":"0","no":"0","abstain":"0"});
    let deadline = w.0[0].1.block_info().time.plus_seconds(604800);
    assert_eq!(
        w.proposal(id),
        json!({
            "title":"title","description":"description","proposer":"bob","start_height":101,
            "min_voting_period":null,"expiration":{"at_time":deadline},"threshold":cfg["threshold"],
            "total_power":"1","msgs":[],"status":"open","votes":empty,"individual_votes":empty,
            "allow_revoting":false,"veto":null,"delegation_module":null
        })
    );
    for (position, status) in [("yes", "passed"), ("no", "rejected")] {
        let vote = json!({"vote":position,"rationale":"reason"});
        let msg =
            json!({"propose":{"title":"title","description":"description","msgs":[],"vote":vote}});
        w.send("guest", SINGLE, msg.clone(), false);
        let id = w
            .q(SINGLE, json!({"next_proposal_id":{}}))
            .as_u64()
            .unwrap();
        w.send("bob", SINGLE, msg, true);
        assert_eq!(w.proposal(id)["status"], status);
        assert_eq!(
            w.q(SINGLE, json!({"get_vote":{"proposal_id":id,"voter":"bob"}}))["vote"]["rationale"],
            "reason"
        );
    }
}

#[test]
fn test_anyone_may_propose_and_proposal_listing() {
    let mut w = Worlds::dao();
    let mut msg =
        json!({"propose":{"title":"open","description":"first","msgs":[],"proposer":"alice"}});
    w.send("guest", SINGLE, msg.clone(), false);
    msg["propose"]["proposer"] = Value::Null;
    w.send("guest", SINGLE, msg, true);
    assert_eq!(w.proposal(1)["proposer"], "guest");
    w.vote("guest", 1, "yes", false);
    w.propose(json!([]));
    w.propose(json!([]));
    w.advance(10);
    let page = w.q(
        SINGLE,
        json!({"list_proposals":{"start_after":1,"limit":1}}),
    );
    assert_eq!(page["proposals"].as_array().unwrap().len(), 1);
    assert_eq!(page["proposals"][0]["id"], 2);
    let reverse = w.q(
        SINGLE,
        json!({"reverse_proposals":{"start_before":3,"limit":2}}),
    );
    assert_eq!(reverse["proposals"][0]["id"], 2);
    assert_eq!(reverse["proposals"][1]["id"], 1);
    assert_eq!(reverse["proposals"][0]["proposal"]["status"], "rejected");
}

#[test]
fn test_three_of_five_multisig() {
    let mut cfg = config();
    cfg["threshold"] = json!({"absolute_count":{"threshold":"3"}});
    let initial =
        ["one", "two", "three", "four", "five"].map(|addr| json!({"addr":addr,"weight":1}));
    let mut w = Worlds::start(init(cfg, json!(initial)));
    let a = w.propose(json!([]));
    for voter in ["one", "two"] {
        w.vote(voter, a, "yes", true);
    }
    assert_eq!(w.proposal(a)["status"], "open");
    w.vote("three", a, "yes", true);
    assert_eq!(w.proposal(a)["status"], "passed");
    w.execute("four", a, true);
    assert_eq!(w.proposal(a)["status"], "executed");
    let b = w.propose(json!([]));
    w.vote("one", b, "yes", true);
    for voter in ["two", "three", "four"] {
        w.vote(voter, b, "no", true);
    }
    assert_eq!(w.proposal(b)["status"], "rejected");
    w.close(b, true);
    assert_eq!(w.proposal(b)["status"], "closed");
}

#[test]
fn test_revoting_playthrough_and_rationale() {
    let mut cfg = config();
    cfg["allow_revoting"] = json!(true);
    let mut w = Worlds::start(init(cfg, members()));
    let id = w.propose(json!([]));
    let ballot = json!({"get_vote":{"proposal_id":id,"voter":"alice"}});
    let change = json!({"update_rationale":{"proposal_id":id,"rationale":"new reason"}});
    assert_eq!(w.q(SINGLE, ballot.clone()), json!({"vote":null}));
    w.send("alice", SINGLE, change.clone(), false);
    w.vote("alice", id, "yes", true);
    w.send("alice", SINGLE, change, true);
    assert_eq!(
        w.q(SINGLE, ballot.clone())["vote"]["rationale"],
        "new reason"
    );
    for position in ["no", "yes"] {
        w.vote("alice", id, position, true);
        assert_eq!(w.proposal(id)["status"], "open");
        assert_eq!(
            w.q(SINGLE, ballot.clone())["vote"]["rationale"],
            Value::Null
        );
    }
    w.vote("alice", id, "yes", false);
    w.vote("bob", id, "abstain", true);
    let votes = w.q(
        SINGLE,
        json!({"list_votes":{"proposal_id":id,"start_after":"alice","limit":1}}),
    );
    assert_eq!(
        votes,
        json!({"votes":[{"voter":"bob","power":"1","individual_power":"1","vote":"abstain","rationale":null}]})
    );
    w.execute("bob", id, false);
    w.advance(10);
    assert_eq!(w.proposal(id)["status"], "passed");
    w.execute("bob", id, true);
    w.vote("alice", id, "no", false);
}

#[test]
fn test_min_duration_and_threshold_validation() {
    for invalid in [
        json!({"min_voting_period":{"time":1}}),
        json!({"min_voting_period":{"height":11}}),
        json!({"threshold":{"absolute_count":{"threshold":"0"}}}),
        json!({"threshold":{"absolute_percentage":{"percentage":{"percent":"0"}}}}),
        json!({"threshold":{"absolute_percentage":{"percentage":{"percent":"1.01"}}}}),
        json!({"threshold":{"threshold_quorum":{"threshold":{"majority":{}},"quorum":{"percent":"1.01"}}}}),
    ] {
        let mut cfg = config();
        cfg.as_object_mut()
            .unwrap()
            .extend(invalid.as_object().unwrap().clone());
        Worlds::empty().create(2, init(cfg, members()), None);
    }
    let mut cfg = config();
    cfg["min_voting_period"] = json!({"height":10});
    let mut w = Worlds::start(init(cfg, members()));
    let a = w.propose(json!([]));
    let b = w.propose(json!([]));
    w.vote("alice", a, "yes", true);
    w.vote("alice", b, "no", true);
    assert_eq!(w.proposal(b)["status"], "rejected");
    w.advance(9);
    assert_eq!(w.proposal(a)["status"], "open");
    w.close(a, false);
    w.advance(1);
    assert_eq!(w.proposal(a)["status"], "passed");
    w.close(a, false);
    w.vote("bob", a, "yes", false);
    w.execute("alice", a, true);
}

#[test]
fn quorum_edge_cases_and_threshold_rounding() {
    let percentage = |rate: &str| json!({"absolute_percentage":{"percentage":{"percent":rate}}});
    let quorum = |rate: &str| json!({"threshold_quorum":{"threshold":{"majority":{}},"quorum":{"percent":rate}}});
    for (rule, alice, bob, early, final_status) in [
        (percentage("0.5"), "yes", "no", "passed", "passed"),
        (
            percentage("0.500000001"),
            "yes",
            "no",
            "rejected",
            "rejected",
        ),
        (
            percentage("1"),
            "abstain",
            "abstain",
            "rejected",
            "rejected",
        ),
        (percentage("1"), "yes", "abstain", "passed", "passed"),
        (quorum("0.5"), "yes", "", "open", "passed"),
        (quorum("0.51"), "yes", "", "open", "rejected"),
        (quorum("1"), "yes", "abstain", "passed", "passed"),
        (
            config()["threshold"].clone(),
            "yes",
            "no",
            "rejected",
            "rejected",
        ),
    ] {
        let mut cfg = config();
        cfg["threshold"] = rule;
        let mut w = Worlds::start(init(
            cfg,
            json!([{"addr":"alice","weight":1},{"addr":"bob","weight":1}]),
        ));
        let id = w.propose(json!([]));
        w.vote("alice", id, alice, true);
        if !bob.is_empty() {
            w.vote("bob", id, bob, true);
        }
        assert_eq!(w.proposal(id)["status"], early);
        w.advance(10);
        assert_eq!(w.proposal(id)["status"], final_status);
    }
}

#[test]
fn test_execution_failed_and_bank_send() {
    for catch in [false, true] {
        let mut cfg = config();
        cfg["close_proposal_on_execution_failure"] = json!(catch);
        let mut w = Worlds::start(init(cfg, members()));
        let set = wasm(CORE, json!({"set_item":{"key":"meeting","value":"Monday"}}));
        let id = w.propose(json!([set, bank(10)]));
        w.vote("alice", id, "yes", true);
        w.execute("bob", id, catch);
        assert_eq!(w.item("meeting"), Value::Null);
        assert_eq!(
            w.proposal(id)["status"],
            if catch { "execution_failed" } else { "passed" }
        );
        w.close(id, false);
        for (_, app) in &mut w.0 {
            app.send_tokens(
                Addr::unchecked("creator"),
                Addr::unchecked(CORE),
                &coins(10, "ujuno"),
            )
            .unwrap();
        }
        w.execute("bob", id, !catch);
        for (_, app) in &w.0 {
            let funds = app.wrap().query_balance("recipient", "ujuno").unwrap();
            assert_eq!(funds.amount.u128(), if catch { 0 } else { 10 });
        }
        if !catch {
            assert_eq!(w.item("meeting"), "Monday");
        }
    }
}

#[test]
fn test_allow_revoting_config_changes() {
    let mut w = Worlds::dao();
    let id = w.propose(json!([]));
    let mut cfg = w.q(SINGLE, json!({"config":{}}));
    cfg["allow_revoting"] = json!(true);
    let update = json!({"update_config":cfg});
    w.send("alice", SINGLE, update.clone(), false);
    let change = w.propose(json!([wasm(SINGLE, update)]));
    w.vote("alice", change, "yes", true);
    w.execute("alice", change, true);
    assert_eq!(w.q(SINGLE, json!({"config":{}})), cfg);
    w.vote("bob", id, "yes", true);
    w.vote("bob", id, "no", false);
    let fresh = w.propose(json!([]));
    w.vote("bob", fresh, "yes", true);
    w.vote("bob", fresh, "no", true);
}

#[test]
fn test_proposal_too_large() {
    let mut w = Worlds::dao();
    let mut msg = json!({"propose":{"title":"title","description":"x","msgs":[]}});
    w.send("alice", SINGLE, msg.clone(), true);
    let len = to_json_binary(&w.proposal(1)).unwrap().len();
    for size in [30_000, 30_001] {
        msg["propose"]["description"] = json!("x".repeat(size - len + 1));
        w.send("alice", SINGLE, msg.clone(), size == 30_000);
    }
    assert_eq!(w.q(SINGLE, json!({"proposal_count":{}})), 2);
}

#[test]
fn replay_cwfiddle_transactions() {
    let session: Value = serde_json::from_str(include_str!("../dao-dao.cwfiddle.json")).unwrap();
    let chain = &session["chains"][0];
    let log: Value = serde_json::from_str(chain["log"].as_str().unwrap()).unwrap();
    let mut w = Worlds::empty();
    for (_, app) in &mut w.0 {
        app.update_block(|b| {
            b.height = log["genesis"]["height"].as_u64().unwrap();
            b.time =
                cosmwasm_std::Timestamp::from_seconds(log["genesis"]["time"].as_u64().unwrap());
        });
    }
    let mut expected = session["expected"]["accepted"].as_array().unwrap().iter();
    for action in log["actions"].as_array().unwrap() {
        match action["kind"].as_str().unwrap() {
            "account" => assert_eq!(action["balances"], json!([])),
            "storeCode" => (), // Rust wrappers were registered in file order.
            "advanceBlock" => {
                assert_eq!(action["seconds"], 5);
                w.advance(1);
            }
            "transaction" => {
                let actor = action["sender"].as_str().unwrap();
                let m = &action["message"];
                assert_eq!(m["funds"], json!([]));
                let ok = expected.next().unwrap().as_bool().unwrap();
                match m["kind"].as_str().unwrap() {
                    "instantiate" => {
                        assert!(ok);
                        for (_, app) in &mut w.0 {
                            let address = app
                                .instantiate_contract(
                                    m["codeId"].as_u64().unwrap(),
                                    Addr::unchecked(actor),
                                    &m["msg"],
                                    &[],
                                    m["label"].as_str().unwrap(),
                                    None,
                                )
                                .unwrap();
                            assert_eq!(address, CORE);
                        }
                    }
                    "execute" => w.send(actor, m["target"].as_str().unwrap(), m["msg"].clone(), ok),
                    other => panic!("Unhandled message {other}"),
                }
            }
            other => panic!("Unhandled action {other}"),
        }
    }
    assert!(expected.next().is_none());
    assert_eq!(
        w.q(
            chain["pin"]["address"].as_str().unwrap(),
            chain["pin"]["msg"].clone()
        ),
        json!({"item":"Tuesday"})
    );
    assert_eq!(
        w.q(SINGLE, json!({"list_proposals":{}})),
        session["expected"]["proposals"]
    );
    assert_eq!(
        w.q(GROUP, json!({"list_members":{}})),
        json!({"members":[{"addr":"bob","weight":1},{"addr":"carol","weight":5}]})
    );
}

// Intentionally smaller than upstream. Do not silently drop a requested feature.
#[test]
fn port_rejects_unavailable_configuration() {
    let mut w = Worlds::empty();
    w.0.retain(|(name, _)| *name != "DAO DAO");
    let base = init(config(), members());
    let mut msg = base.clone();
    msg["voting_module_instantiate_info"]["salt"] = json!("AQ==");
    w.create(2, msg, None);
    let mut group = new_group(members());
    group["group_contract"]["new"]["cw4_group_salt"] = json!("AQ==");
    w.create(3, group, None);
    let mut msg = base.clone();
    msg["automatically_add_cw20s"] = json!(true);
    w.create(2, msg, None);
    let mut msg = base.clone();
    msg["proposal_modules_instantiate_info"] = json!([
        base["proposal_modules_instantiate_info"][0],
        base["proposal_modules_instantiate_info"][0]
    ]);
    w.create(2, msg, None);
    for extra in [
        json!({"delegation_module":"delegations"}),
        json!({"pre_propose_info":{"module_may_propose":{"info":base["proposal_modules_instantiate_info"][0]}}}),
        json!({"veto":{"vetoer":"reviewer","timelock_duration":{"height":2},"early_execute":false,"veto_before_passed":true}}),
    ] {
        let mut cfg = config();
        cfg.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        w.create(2, init(cfg, members()), None);
    }
    w.create(2, base, Some(CORE));
}

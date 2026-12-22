// Adapted cases follow the source notices in cw3, cw4, market, cw20-stake,
// stream, mirror, names and lottery. See README.md for exact source revisions.
mod support;
use cosmwasm_std::{coin, coins, to_json_binary, Addr, Empty};
use cw_multi_test::{App, Contract, ContractWrapper, Executor};
use serde_json::{json, Value};
use support::{replay, token};

macro_rules! code {
    ($path:path) => {{
        use $path as c;
        Box::new(ContractWrapper::new(c::execute, c::instantiate, c::query))
            as Box<dyn Contract<Empty>>
    }};
}
fn read(app: &App, target: &str, query: Value) -> Value {
    app.wrap().query_wasm_smart(target, &query).unwrap()
}
fn funds(app: &App, target: &str, denom: &str) -> u128 {
    app.wrap()
        .query_balance(target, denom)
        .unwrap()
        .amount
        .u128()
}

#[test]
fn test_execute_works_and_close_works() {
    // cw3-fixed-multisig, Apache-2.0. Copyright 2021,2022 Confio GmbH.
    for contract in [
        code!(cw3_fixed_multisig::contract),
        code!(multisig::multisig::contract),
    ] {
        let mut app = App::default();
        let code_id = app.store_code(contract);
        let owner = Addr::unchecked("admin0001");
        let voter = Addr::unchecked("voter0003");
        let group = app.instantiate_contract(code_id, owner.clone(), &json!({
            "voters":[{"addr":owner,"weight":1},{"addr":voter,"weight":3},{"addr":"voterxxxx","weight":0}],
            "threshold":{"absolute_count":{"weight":3}},"max_voting_period":{"height":10}
        }), &[], "multisig", None).unwrap();
        let propose = json!({"propose":{"title":"Payment","description":"One coin","msgs":[
            {"bank":{"send":{"to_address":"somebody","amount":coins(1,"BTC")}}}
        ]}});
        let execute = json!({"execute":{"proposal_id":1}});
        let vote = json!({"vote":{"proposal_id":1,"vote":"yes"}});
        app.execute_contract(owner.clone(), group.clone(), &propose, &[])
            .unwrap();
        assert!(app
            .execute_contract(owner.clone(), group.clone(), &execute, &[])
            .is_err());
        assert!(app
            .execute_contract(Addr::unchecked("voterxxxx"), group.clone(), &vote, &[])
            .is_err());
        assert!(app
            .execute_contract(owner.clone(), group.clone(), &vote, &[])
            .is_err());
        app.execute_contract(voter.clone(), group.clone(), &vote, &[])
            .unwrap();
        assert!(app
            .execute_contract(voter.clone(), group.clone(), &execute, &[])
            .is_err());
        let proposal = json!({"proposal":{"proposal_id":1}});
        assert_eq!(
            read(&app, group.as_str(), proposal.clone())["status"],
            "passed"
        );
        app.sudo(cw_multi_test::SudoMsg::Bank(
            cw_multi_test::BankSudo::Mint {
                to_address: group.to_string(),
                amount: coins(1, "BTC"),
            },
        ))
        .unwrap();
        app.execute_contract(owner.clone(), group.clone(), &propose, &[])
            .unwrap();
        let close = json!({"close":{"proposal_id":2}});
        assert!(app
            .execute_contract(owner.clone(), group.clone(), &close, &[])
            .is_err());
        app.update_block(|b| b.height += 10);
        app.execute_contract(voter.clone(), group.clone(), &close, &[])
            .unwrap();
        assert_eq!(
            read(&app, group.as_str(), json!({"proposal":{"proposal_id":2}}))["status"],
            "rejected"
        );
        app.execute_contract(voter.clone(), group.clone(), &execute, &[])
            .unwrap();
        assert_eq!(funds(&app, "somebody", "BTC"), 1);
        assert_eq!(read(&app, group.as_str(), proposal)["status"], "executed");
        assert!(app.execute_contract(voter, group, &execute, &[]).is_err());
    }
}

#[test]
fn multisig_gallery() {
    for install in [
        (|app: &mut App| {
            app.store_code(code!(cw3_fixed_multisig::contract));
        }) as fn(&mut App),
        |app| {
            app.store_code(code!(multisig::multisig::contract));
        },
    ] {
        let runs = replay("cw3/build/replay.json", install);
        assert_eq!(funds(&runs[0], "printer", "uwork"), 15);
    }
}

#[test]
fn hooks_fire() {
    // cw4-group, Apache-2.0. Copyright 2021,2022 Confio GmbH.
    for install in [
        (|app: &mut App| {
            app.store_code(code!(cw4_group::contract));
            app.store_code(code!(weight_log::weight_log::contract));
        }) as fn(&mut App),
        |app| {
            app.store_code(code!(group::group::contract));
            app.store_code(code!(weight_log::weight_log::contract));
        },
    ] {
        let mut runs = replay("cw4/build/replay.json", install);
        let app = &mut runs[0];
        assert_eq!(
            read(app, "contract1", json!({"last":{}})),
            json!([
                {"key":"funny","old":null,"new":5},{"key":"somebody","old":11,"new":20},
                {"key":"else","old":6,"new":null}
            ])
        );
        let admin = Addr::unchecked("juan");
        let group = Addr::unchecked("contract0");
        for hook in ["contract1", "missing"] {
            app.execute_contract(
                admin.clone(),
                group.clone(),
                &json!({"add_hook":{"addr":hook}}),
                &[],
            )
            .unwrap();
        }
        let update = json!({"update_members":{"add":[],"remove":["somebody"]}});
        assert!(app.execute_contract(admin, group, &update, &[]).is_err());
        assert_eq!(read(app, "contract1", json!({"changes":{}})), 3);
        assert_eq!(
            read(app, "contract0", json!({"total_weight":{}}))["weight"],
            20
        );
    }
}

#[test]
fn test_auto_compounding_staking() {
    // Copyright 2022 DAO DAO. BSD-3-Clause.
    for install in [
        (|app: &mut App| {
            app.store_code(token());
            app.store_code(code!(cw20_stake::contract));
        }) as fn(&mut App),
        |app| {
            app.store_code(token());
            app.store_code(code!(stake_pool::stake_pool::contract));
        },
    ] {
        let mut runs = replay("cw20-stake/build/replay.json", install);
        let app = &mut runs[0];
        let historical = |height| {
            read(
                app,
                "contract1",
                json!({"staked_balance_at_height":{"address":"bob","height":height}}),
            )["balance"]
                .clone()
        };
        assert_eq!(historical(7), "0");
        assert_eq!(historical(8), "50");
        assert_eq!(
            read(app, "contract0", json!({"balance":{"address":"bob"}}))["balance"],
            "65"
        );
        app.update_block(|b| b.height += 1);
        assert_eq!(
            read(app, "contract1", json!({"total_staked_at_height":{}}))["total"],
            "125"
        );
        assert_eq!(
            read(
                app,
                "contract1",
                json!({"staked_value":{"address":"alice"}})
            )["value"],
            "260"
        );
        assert_eq!(
            read(app, "contract1", json!({"total_value":{}}))["total"],
            "325"
        );
        let fake = json!({"receive":{"sender":"bob","amount":"10","msg":to_json_binary(&json!({"stake":{}})).unwrap()}});
        assert!(app
            .execute_contract(
                Addr::unchecked("bob"),
                Addr::unchecked("contract1"),
                &fake,
                &[]
            )
            .is_err());
    }
}

#[test]
fn test_distribute_nothing_claimable_and_post_completion() {
    // Copyright 2022 DAO DAO. BSD-3-Clause.
    for install in [
        (|app: &mut App| {
            app.store_code(code!(cw_vesting::contract));
        }) as fn(&mut App),
        |app| {
            app.store_code(code!(stream::stream::contract));
        },
    ] {
        let runs = replay("stream/build/replay.json", install);
        for app in &runs {
            assert_eq!(funds(app, "receiver", "uwork"), 100000000);
        }
    }
}

#[test]
fn sell_nft_buy_nft_and_withdraw_fees() {
    // Copyright 2021 Giancarlos Salas. See market/LICENSE and market/NOTICE.
    for install in [
        (|app: &mut App| {
            app.store_code(code!(certificate::certificate::contract));
            app.store_code(code!(cw_dsp_nft_market::contract));
        }) as fn(&mut App),
        |app| {
            app.store_code(code!(certificate::certificate::contract));
            app.store_code(code!(escrow::escrow::contract));
        },
    ] {
        let mut runs = replay("market/build/replay.json", install);
        let owner = json!({"owner_of":{"token_id":"1"}});
        assert_eq!(read(&runs[1], "contract0", owner.clone()), "owner");
        let app = &mut runs[0];
        assert_eq!(read(app, "contract0", owner), "buyer");
        assert_eq!(funds(app, "owner", "earth"), 1980);
        let withdraw = json!({"withdraw_fees":{"amount":"20","denom":"earth"}});
        let market = Addr::unchecked("contract1");
        assert!(app
            .execute_contract(Addr::unchecked("buyer"), market.clone(), &withdraw, &[])
            .is_err());
        app.execute_contract(Addr::unchecked("creator"), market, &withdraw, &[])
            .unwrap();
        assert_eq!(funds(app, "creator", "earth"), 20);
    }
}

#[test]
fn open_position() {
    // Copyright 2020 Mirror Protocol. Apache-2.0. See mirror/NOTICE.
    let runs = replay("mirror/build/replay.json", |app| {
        app.store_code(token());
        app.store_code(code!(synthetic_mint::synthetic_mint::contract));
    });
    assert_eq!(funds(&runs[0], "alice", "uusd"), 1000000);
    assert_eq!(
        read(&runs[0], "contract0", json!({"token_info":{}}))["total_supply"],
        "0"
    );
}

#[test]
fn register_success_and_invalid_tickets() {
    // Copyright 2020 0xantman. Apache-2.0. See lottery/NOTICE.
    let runs = replay("lottery/build/replay.json", |app| {
        app.store_code(code!(ticket_book::ticket_book::contract));
    });
    let app = &runs[0];
    let check = json!({"combination":{"address":"addr0000","lottery_id":1}});
    assert_eq!(
        read(app, "contract0", check)["combination"],
        json!(["1e3fab", "abcdef", "123456", "affe3b", "098765"])
    );
    assert_eq!(
        read(app, "contract0", json!({"count_player":{"lottery_id":1}})),
        "2"
    );
    assert_eq!(funds(app, "addr0001", "ust"), 7000000);
    let mut app = App::new(|r, _, s| {
        r.bank
            .init_balance(
                s,
                &Addr::unchecked("player"),
                vec![coin(5000000, "ust"), coin(1000000, "other")],
            )
            .unwrap()
    });
    let id = app.store_code(code!(ticket_book::ticket_book::contract));
    let player = Addr::unchecked("player");
    let book = app
        .instantiate_contract(
            id,
            player.clone(),
            &json!({"denom_stable":"ust","block_time_play":app.block_info().time.seconds()+5}),
            &[],
            "book",
            None,
        )
        .unwrap();
    for (codes, payment) in [
        (vec!["1e3fab"], vec![]),
        (vec!["1e3fab"], vec![coin(1000000, "ust"), coin(1, "other")]),
        (vec!["1e3fab"], coins(1000000, "other")),
        (vec!["1e3far"], coins(1000000, "ust")),
        (vec!["1e3far", "1e3fac"], coins(2000000, "ust")),
        (vec!["1e3fae", "1e3fa2"], coins(1000000, "ust")),
        (vec!["1e3fae", "1e3fa2"], coins(3000000, "ust")),
    ] {
        let msg = json!({"register":{"combination":codes}});
        assert!(app
            .execute_contract(player.clone(), book.clone(), &msg, &payment)
            .is_err());
    }
    assert_eq!(
        read(
            &app,
            book.as_str(),
            json!({"count_ticket":{"lottery_id":1}})
        ),
        "0"
    );
}

#[test]
fn query_addresses_and_remove_primary() {
    // Copyright 2022 mattverse. Apache-2.0. See names/NOTICE.
    for install in [
        (|app: &mut App| {
            app.store_code(code!(directory::directory::contract));
            app.store_code(code!(icns_resolver::contract));
        }) as fn(&mut App),
        |app| {
            app.store_code(code!(directory::directory::contract));
            app.store_code(code!(resolver::resolver::contract));
        },
    ] {
        let runs = replay("names/build/replay.json", install);
        let app = &runs[0];
        let cosmos = "cosmos1cyyzpxplxdzkeea7kwsydadg87357qnalx9dqz";
        let juno = "juno1d2kh2xaen7c0zv3h7qnmghhwhsmmassqffq35s";
        let primary = |address| {
            read(
                app,
                "contract1",
                json!({"primary_name":{"address":address}}),
            )
        };
        assert_eq!(primary(cosmos), json!({"name":"alice"}));
        assert_eq!(primary(juno), json!({"name":""}));
        assert_eq!(
            read(app, "contract1", json!({"addresses":{"name":"alice"}})),
            json!({"addresses":[{"bech32_prefix":"cosmos","address":cosmos}]})
        );
        assert_eq!(
            read(
                app,
                "contract1",
                json!({"address":{"name":"alice","bech32_prefix":"juno"}})
            ),
            json!({"address":""})
        );
    }
}

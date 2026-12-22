// SPDX-License-Identifier: GPL-3.0-only
// CWScript adaptation, 2026-12-22. Astroport, astroport-fi/astroport-core
// e5193b3903f01324424395022126d4e66258f887. See README.md for differences.

use astroport::asset::{native_asset_info, Asset, AssetInfo, AssetInfoExt, PairInfo};
use cosmwasm_std::{coins, to_json_binary, Addr, Coin, Uint128};
use cw_multi_test::{App, AppResponse, ContractWrapper, Executor};
use serde_json::{json, Value};

fn store(app: &mut App, port: bool) {
    use astro_factory::astro_factory::contract as factory;
    use astro_xyk::astro_xyk::contract as pair;
    use pool_share::pool_share::contract as lp;
    use reward_bank::reward_bank::contract as bank;
    app.store_code(Box::new(
        ContractWrapper::new(factory::execute, factory::instantiate, factory::query)
            .with_reply(factory::reply),
    ));
    app.store_code(Box::new(
        ContractWrapper::new(pair::execute, pair::instantiate, pair::query).with_reply(pair::reply),
    ));
    app.store_code(Box::new(ContractWrapper::new(
        lp::execute,
        lp::instantiate,
        lp::query,
    )));
    app.store_code(Box::new(ContractWrapper::new(
        bank::execute,
        bank::instantiate,
        bank::query,
    )));
    if port {
        use astro_incentives::astro_incentives::contract as stake;
        app.store_code(Box::new(ContractWrapper::new(
            stake::execute,
            stake::instantiate,
            stake::query,
        )));
    } else {
        use astroport_incentives::{
            execute::execute, instantiate::instantiate, query::query, reply::reply,
        };
        app.store_code(Box::new(
            ContractWrapper::new(execute, instantiate, query).with_reply(reply),
        ));
    }
}

fn gallery() -> Value {
    serde_json::from_str(&include_str!("../rewards.scenario.json").replace("$rate:string", "10"))
        .unwrap()
}

fn rewards(port: bool) -> Vec<Value> {
    let scenario = gallery();
    let mut app = App::new(|router, _, storage| {
        for (name, funding) in scenario["actors"].as_object().unwrap() {
            router
                .bank
                .init_balance(
                    storage,
                    &Addr::unchecked(name),
                    serde_json::from_value(funding.clone()).unwrap(),
                )
                .unwrap();
        }
    });
    store(&mut app, port);
    let mut observations = vec![];
    for (i, step) in scenario["steps"].as_array().unwrap().iter().enumerate() {
        app.update_block(|b| {
            b.height += 1;
            b.time = b.time.plus_seconds(step["seconds"].as_u64().unwrap_or(5));
        });
        let sender = Addr::unchecked(step["sender"].as_str().unwrap());
        let funds: Vec<Coin> = step
            .get("funds")
            .map(|v| serde_json::from_value(v.clone()).unwrap())
            .unwrap_or_default();
        if let Some(code) = step["code"].as_u64() {
            app.instantiate_contract(code, sender, &step["msg"], &funds, "example", None)
                .unwrap();
        } else {
            let addr = Addr::unchecked(step["address"].as_str().unwrap());
            app.execute_contract(sender, addr, &step["msg"], &funds)
                .unwrap();
        }
        if i >= 6 {
            for user in ["alice", "bob"] {
                let msg = json!({"deposit":{"lp_token":"contract2","user":user}});
                let stake: Uint128 = app.wrap().query_wasm_smart("contract4", &msg).unwrap();
                if !stake.is_zero() {
                    let msg = json!({"pending_rewards":{"lp_token":"contract2","user":user}});
                    let pending: Value = app.wrap().query_wasm_smart("contract4", &msg).unwrap();
                    observations.push(json!([stake, pending]));
                }
            }
        }
    }
    for (user, total) in [("alice", 200), ("bob", 150)] {
        assert_eq!(
            app.wrap()
                .query_balance(user, "ureward")
                .unwrap()
                .amount
                .u128(),
            total
        );
    }
    let pending = json!({"pending_rewards":{"lp_token":"contract2","user":"alice"}});
    let expected: Value = app.wrap().query_wasm_smart("contract4", &pending).unwrap();
    assert_eq!(expected[0]["amount"], "50");
    for msg in [
        json!({"claim_rewards":{"lp_tokens":["contract2","contract2"]}}),
        json!({"set_tokens_per_second":{"amount":"20000"}}),
    ] {
        let who = if msg.get("claim_rewards").is_some() {
            "alice"
        } else {
            "bob"
        };
        app.execute_contract(
            Addr::unchecked(who),
            Addr::unchecked("contract4"),
            &msg,
            &[],
        )
        .unwrap_err();
    }
    // A failed payment from the test bank must leave the accrued index claimable.
    app.update_block(|b| b.time = b.time.plus_seconds(1000));
    let before: Value = app.wrap().query_wasm_smart("contract4", &pending).unwrap();
    let claim = json!({"claim_rewards":{"lp_tokens":["contract2"]}});
    let err = app
        .execute_contract(
            Addr::unchecked("alice"),
            Addr::unchecked("contract4"),
            &claim,
            &[],
        )
        .unwrap_err();
    assert!(format!("{err:#}").contains("10050"));
    assert_eq!(
        app.wrap()
            .query_wasm_smart::<Value>("contract4", &pending)
            .unwrap(),
        before
    );
    observations
}

#[test]
fn rewards_and_failed_claim() {
    assert_eq!(rewards(false), rewards(true));
}

// Small cw-multi-test fixture matching the methods used in test_stake_unstake.
// Both implementations share the same pool, LP token and balances.
struct Setup<const PORT: bool> {
    app: App,
    owner: Addr,
    generator: Addr,
    factory: Addr,
}

impl<const PORT: bool> Setup<PORT> {
    fn new(owner: &str, reward: &AssetInfo, old_vesting: bool) -> anyhow::Result<Self> {
        assert!(!old_vesting);
        let owner = Addr::unchecked(owner);
        let mut app = App::default();
        store(&mut app, PORT);
        let mut init = gallery()["steps"][0]["msg"].clone();
        init["owner"] = json!(owner);
        let factory = app.instantiate_contract(1, owner.clone(), &init, &[], "factory", None)?;
        let msg = json!({"owner":owner,"factory":factory,"astro_token":reward,"vesting_contract":"vesting"});
        let generator =
            app.instantiate_contract(5, owner.clone(), &msg, &[], "incentives", None)?;
        Ok(Self {
            app,
            owner,
            generator,
            factory,
        })
    }
    fn create_pair(&mut self, infos: &[AssetInfo]) -> anyhow::Result<PairInfo> {
        let msg = json!({"create_pair":{"asset_infos":infos,"pair_type":{"xyk":{}}}});
        self.app
            .execute_contract(self.owner.clone(), self.factory.clone(), &msg, &[])?;
        Ok(self
            .app
            .wrap()
            .query_wasm_smart(&self.factory, &json!({"pair":{"asset_infos":infos}}))?)
    }
    fn provide_liquidity(
        &mut self,
        user: &Addr,
        assets: &[Asset],
        pair: &Addr,
        auto_stake: bool,
    ) -> anyhow::Result<AppResponse> {
        let funds: Vec<_> = assets
            .iter()
            .map(|asset| asset.as_coin().unwrap())
            .collect();
        self.app
            .init_modules(|r, _, s| r.bank.init_balance(s, user, funds.clone()))?;
        let msg = json!({"provide_liquidity":{"assets":assets,"auto_stake":auto_stake}});
        self.app
            .execute_contract(user.clone(), pair.clone(), &msg, &funds)
    }
    fn stake(&mut self, user: &Addr, lp: Asset) -> anyhow::Result<AppResponse> {
        let hook = to_json_binary(&json!({"deposit":{"recipient":null}}))?;
        let msg = json!({"send":{"contract":self.generator,"amount":lp.amount,"msg":hook}});
        self.app.execute_contract(
            user.clone(),
            Addr::unchecked(lp.info.to_string()),
            &msg,
            &[],
        )
    }
    fn unstake(
        &mut self,
        user: &Addr,
        lp: &str,
        amount: impl Into<Uint128>,
    ) -> anyhow::Result<AppResponse> {
        let msg = json!({"withdraw":{"lp_token":lp,"amount":amount.into()}});
        self.app
            .execute_contract(user.clone(), self.generator.clone(), &msg, &[])
    }
}

mod original {
    use super::*;
    use astroport_incentives::error::ContractError;
    type Helper = Setup<false>;
    include!("../build/staking_original.rs");
}
mod port {
    use super::*;
    use astro_incentives::astro_incentives::error::ContractError;
    type Helper = Setup<true>;
    include!("../build/staking_port.rs");
}

// Changing allocations must settle the preceding interval at the old weights.
fn reallocate<const PORT: bool>() -> Vec<Value> {
    let mut fixture =
        Setup::<PORT>::new("alice", &native_asset_info("ureward".into()), false).unwrap();
    let alice = fixture.owner.clone();
    let mut tokens = vec![];
    for denom in ["ubbb", "uccc"] {
        let assets = [
            native_asset_info("uaaa".into()),
            native_asset_info(denom.into()),
        ];
        let pair = fixture.create_pair(&assets).unwrap();
        let funds = assets.map(|info| Asset {
            info,
            amount: Uint128::new(1000000),
        });
        fixture
            .provide_liquidity(&alice, &funds, &pair.contract_addr, false)
            .unwrap();
        fixture
            .stake(
                &alice,
                Asset {
                    info: AssetInfo::Token {
                        contract_addr: pair.liquidity_token.clone(),
                    },
                    amount: Uint128::new(100000),
                },
            )
            .unwrap();
        tokens.push(pair.liquidity_token);
    }
    let app = &mut fixture.app;
    let incentives = fixture.generator;
    let execute = |app: &mut App, msg: Value| {
        app.execute_contract(alice.clone(), incentives.clone(), &msg, &[])
            .unwrap();
    };
    let pending = |app: &App| {
        tokens
            .iter()
            .map(|token| {
                let q = json!({"pending_rewards":{"lp_token":token,"user":alice}});
                let rewards: Value = app.wrap().query_wasm_smart(&incentives, &q).unwrap();
                rewards[0]["amount"].clone()
            })
            .collect::<Vec<_>>()
    };
    execute(
        app,
        json!({"setup_pools":{"pools":[[tokens[0],"1"],[tokens[1],"3"]]}}),
    );
    execute(app, json!({"set_tokens_per_second":{"amount":"40"}}));
    app.update_block(|b| b.time = b.time.plus_seconds(10));
    assert_eq!(pending(app), vec![json!("100"), json!("300")]);
    execute(app, json!({"setup_pools":{"pools":[[tokens[1],"1"]]}}));
    app.update_block(|b| b.time = b.time.plus_seconds(10));
    pending(app)
}

#[test]
fn rewards_after_pool_removal() {
    let expected = reallocate::<false>();
    assert_eq!(expected, vec![json!("100"), json!("700")]);
    assert_eq!(reallocate::<true>(), expected);
}

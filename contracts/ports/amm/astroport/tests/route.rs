// SPDX-License-Identifier: GPL-3.0-only
// CWScript adaptation, 2026-12-22. Astroport, astroport-fi/astroport-core
// e5193b3903f01324424395022126d4e66258f887. See README.md for differences.

use cosmwasm_std::{
    coin, coins, from_json, to_json_binary, Addr, Decimal, Decimal256, Uint128, Uint64,
};
use cw_multi_test::{App, ContractWrapper, Executor};
use serde_json::{json, Value};

// The stable crate exposes compute_d but keeps calc_y private.
#[path = "../build/upstream/contracts/pair_stable/src/math.rs"]
mod original_math;

#[test]
fn amplified_curve() {
    use astro_stable::astro_stable::implementation::{fixed, invariant, solve};
    let decimal = |n| Decimal256::from_atomics(Uint128::new(n), 6).unwrap();
    for amp in [1u64, 10, 100, 1000, 1_000_000] {
        let scaled = Uint64::new(amp * original_math::AMP_PRECISION);
        for (x, y) in [
            (1_000_000, 1_000_000),
            (120_000, 3_400_000),
            (90_000_000_000, 72_000_000_000),
        ] {
            let pools = [decimal(x), decimal(y)];
            let d = original_math::compute_d(scaled, &pools).unwrap();
            assert_eq!(invariant(x.into(), y.into(), amp).unwrap(), d.atomics());
            for offer in [1, 501, 10_000, x / 2] {
                let expected =
                    original_math::calc_y(scaled, decimal(x + offer), &pools, 6).unwrap();
                assert_eq!(
                    solve(x.into(), y.into(), amp, fixed((x + offer).into())).unwrap(),
                    expected
                );
            }
        }
    }
}

#[test]
fn constant_product_quotes() {
    use astro_xyk::astro_xyk::implementation as port;
    use astroport_pair::contract as original;
    for (x, y) in [
        (1_000_000u128, 1_000_000u128),
        (500_000, 2_000_000),
        (50_000_000_000, 70_000_000_000),
    ] {
        for n in [1u128, 1000, 1001, 10_000, 100_000] {
            for fee in [Decimal::zero(), Decimal::permille(3), Decimal::percent(1)] {
                let q = port::compute_swap(x.into(), y.into(), n.into(), fee, 0).unwrap();
                assert_eq!(
                    (q.return_amount, q.spread_amount, q.commission_amount),
                    original::compute_swap(x.into(), y.into(), n.into(), fee).unwrap()
                );
                let r = port::reverse(x.into(), y.into(), n.into(), fee, 0).unwrap();
                assert_eq!(
                    (r.offer_amount, r.spread_amount, r.commission_amount),
                    original::compute_offer_amount(x.into(), y.into(), n.into(), fee).unwrap()
                );
            }
        }
    }
}

macro_rules! code {
    ($app:ident, $path:path) => {{
        use $path as c;
        $app.store_code(Box::new(
            ContractWrapper::new(c::execute, c::instantiate, c::query).with_reply(c::reply),
        ))
    }};
}

fn query(app: &App, addr: &Addr, msg: Value) -> Value {
    app.wrap().query_wasm_smart(addr, &msg).unwrap()
}

fn route(port: bool) -> Vec<Value> {
    let owner = Addr::unchecked("alice");
    let trader = Addr::unchecked("carol");
    let bob = Addr::unchecked("bob");
    let mut app = App::new(|router, _, storage| {
        for who in [&owner, &trader] {
            router
                .bank
                .init_balance(
                    storage,
                    who,
                    vec![
                        coin(5_000_000, "uaaa"),
                        coin(5_000_000, "ubbb"),
                        coin(5_000_000, "uccc"),
                    ],
                )
                .unwrap();
        }
        router
            .bank
            .init_balance(storage, &bob, coins(10_000, "uccc"))
            .unwrap();
    });
    let (factory, xyk, stable, router) = if port {
        (
            code!(app, astro_factory::astro_factory::contract),
            code!(app, astro_xyk::astro_xyk::contract),
            code!(app, astro_stable::astro_stable::contract),
            code!(app, astro_router::astro_router::contract),
        )
    } else {
        (
            code!(app, astroport_factory::contract),
            code!(app, astroport_pair::contract),
            code!(app, astroport_pair_stable::contract),
            code!(app, astroport_router::contract),
        )
    };
    let lp = if port {
        use pool_share::pool_share::contract as c;
        app.store_code(Box::new(ContractWrapper::new(
            c::execute,
            c::instantiate,
            c::query,
        )))
    } else {
        use cw20_base::contract as c;
        app.store_code(Box::new(ContractWrapper::new(
            c::execute,
            c::instantiate,
            c::query,
        )))
    };
    use astroport_native_coin_registry::contract as reg;
    let registry = app.store_code(Box::new(ContractWrapper::new(
        reg::execute,
        reg::instantiate,
        reg::query,
    )));
    let registry = app
        .instantiate_contract(
            registry,
            owner.clone(),
            &json!({"owner":owner}),
            &[],
            "registry",
            None,
        )
        .unwrap();
    app.execute_contract(
        owner.clone(),
        registry.clone(),
        &json!({"add":{"native_coins":[["uaaa",6],["ubbb",6],["uccc",6]]}}),
        &[],
    )
    .unwrap();
    let scenario: Value =
        serde_json::from_str(&include_str!("../scenario.json").replace("$minimum:string", "9867"))
            .unwrap();
    let steps = &scenario["steps"];
    let mut init = steps[0]["msg"].clone();
    init["token_code_id"] = json!(lp);
    init["coin_registry_address"] = json!(registry);
    init["pair_configs"][0]["code_id"] = json!(xyk);
    init["pair_configs"][1]["code_id"] = json!(stable);
    let factory = app
        .instantiate_contract(factory, owner.clone(), &init, &[], "factory", None)
        .unwrap();
    let mut pairs = vec![];
    let mut tokens = vec![];
    let mut results = vec![];
    for i in [1, 3] {
        let create = &steps[i]["msg"];
        app.execute_contract(owner.clone(), factory.clone(), create, &[])
            .unwrap();
        let mut infos = create["create_pair"]["asset_infos"].clone();
        infos.as_array_mut().unwrap().reverse();
        let info = query(&app, &factory, json!({"pair":{"asset_infos":infos}}));
        let pair = Addr::unchecked(info["contract_addr"].as_str().unwrap());
        let token = Addr::unchecked(info["liquidity_token"].as_str().unwrap());
        results.push(info);
        let mut duplicate = create.clone();
        duplicate["create_pair"]["asset_infos"] = infos;
        app.execute_contract(owner.clone(), factory.clone(), &duplicate, &[])
            .unwrap_err();
        let provide = &steps[i + 1];
        let funds: Vec<cosmwasm_std::Coin> =
            serde_json::from_value(provide["funds"].clone()).unwrap();
        app.execute_contract(owner.clone(), pair.clone(), &provide["msg"], &funds)
            .unwrap();
        let pool = query(&app, &pair, json!({"pool":{}}));
        let missing =
            app.execute_contract(owner.clone(), pair.clone(), &provide["msg"], &funds[..1]);
        assert!(missing.is_err());
        assert_eq!(query(&app, &pair, json!({"pool":{}})), pool);
        results.push(pool);
        let locked = query(&app, &token, json!({"balance":{"address":pair}}));
        assert_eq!(locked["balance"], "1000");
        pairs.push(pair);
        tokens.push(token);
    }
    let router = app
        .instantiate_contract(
            router,
            owner.clone(),
            &json!({"astroport_factory":factory}),
            &[],
            "router",
            None,
        )
        .unwrap();
    let operations = &steps[6]["msg"]["execute_swap_operations"]["operations"];
    let quote = query(
        &app,
        &router,
        json!({"simulate_swap_operations":{"operations":operations,"offer_amount":"10000"}}),
    );
    assert_eq!(quote["amount"], "9867");
    let snapshot = |app: &App| {
        let mut state: Vec<_> = pairs
            .iter()
            .map(|p| query(app, p, json!({"pool":{}})))
            .collect();
        for who in [&bob, &trader, &router] {
            state.push(json!(app.wrap().query_all_balances(who).unwrap()));
        }
        state
    };
    let before = snapshot(&app);
    let mut trade = steps[6]["msg"].clone();
    trade["execute_swap_operations"]["minimum_receive"] = json!("9868");
    let funds = coins(10000, "uaaa");
    let err = app
        .execute_contract(trader.clone(), router.clone(), &trade, &funds)
        .unwrap_err();
    assert!(err.root_cause().to_string().contains("9867"), "{err:#}");
    assert_eq!(snapshot(&app), before);
    let ok = app
        .execute_contract(trader.clone(), router.clone(), &steps[6]["msg"], &funds)
        .unwrap();
    let data: Value = from_json(ok.data.unwrap()).unwrap();
    assert_eq!(data["return_amount"], "9867");
    assert_eq!(
        app.wrap()
            .query_balance(&bob, "uccc")
            .unwrap()
            .amount
            .u128(),
        19867
    );
    results.extend(snapshot(&app));
    results.push(query(&app, &pairs[1], json!({"query_compute_d":{}})));
    for (i, denom) in ["ubbb", "uccc"].into_iter().enumerate() {
        let ask = json!({"info":{"native_token":{"denom":denom}},"amount":"12345"});
        results.push(query(
            &app,
            &pairs[i],
            json!({"reverse_simulation":{"ask_asset":ask}}),
        ));
        let share = query(&app, &pairs[i], json!({"share":{"amount":"123456"}}));
        let hook = to_json_binary(&json!({"withdraw_liquidity":{"assets":[]}})).unwrap();
        let withdraw = json!({"send":{"contract":pairs[i],"amount":"123456","msg":hook}});
        let before = query(&app, &pairs[i], json!({"pool":{}}));
        app.execute_contract(owner.clone(), tokens[i].clone(), &withdraw, &[])
            .unwrap();
        let after = query(&app, &pairs[i], json!({"pool":{}}));
        let n = |x: &Value| x.as_str().unwrap().parse::<u128>().unwrap();
        for j in 0..2 {
            assert_eq!(
                n(&before["assets"][j]["amount"]) - n(&after["assets"][j]["amount"]),
                n(&share[j]["amount"])
            );
        }
        assert_eq!(n(&before["total_share"]) - n(&after["total_share"]), 123456);
        results.push(after);
    }
    results
}

#[test]
fn xyk_to_stable_and_withdrawal() {
    assert_eq!(route(false), route(true));
}

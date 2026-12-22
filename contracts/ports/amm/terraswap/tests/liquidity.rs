// SPDX-License-Identifier: MIT
// Run the gallery's native pools with both sets of contracts.
use cosmwasm_std::{coin, from_json, to_json_binary, Addr, Coin, StdError, StdResult};
use cw_multi_test::{App, ContractWrapper, Executor};
use serde_json::{json, Value};

fn setup(port: bool) -> (App, Value) {
    let scenario: Value = serde_json::from_str(
        &include_str!("../scenario.json")
            .replace("$offer:string", "1000")
            .replace("$minimum:string", "992"),
    )
    .unwrap();
    let mut app = App::new(|r, _, storage| {
        for (user, coins) in scenario["actors"].as_object().unwrap() {
            r.bank
                .init_balance(
                    storage,
                    &Addr::unchecked(user),
                    serde_json::from_value(coins.clone()).unwrap(),
                )
                .unwrap();
        }
        r.bank
            .init_balance(
                storage,
                &Addr::unchecked("dana"),
                vec![coin(100000, "uaaa"), coin(150000, "ubbb")],
            )
            .unwrap();
    });
    macro_rules! store {
        () => {{
            app.store_code(Box::new(
                ContractWrapper::new(factory::execute, factory::instantiate, factory::query)
                    .with_reply(factory::reply),
            ));
            app.store_code(Box::new(
                ContractWrapper::new(pair::execute, pair::instantiate, pair::query)
                    .with_reply(pair::reply),
            ));
            app.store_code(Box::new(ContractWrapper::new(
                token::execute,
                |deps, env, info, msg: Value| -> StdResult<_> {
                    let init = from_json(to_json_binary(&msg)?)?;
                    token::instantiate(deps, env, info, init)
                        .map_err(|e| StdError::generic_err(e.to_string()))
                },
                token::query,
            )));
            app.store_code(Box::new(ContractWrapper::new(
                router::execute,
                router::instantiate,
                router::query,
            )));
        }};
    }
    if port {
        use generated::terraswap_router::contract as router;
        use route_factory::route_factory::contract as factory;
        use route_pair::route_pair::contract as pair;
        use route_token::route_token::contract as token;
        store!();
    } else {
        use crate::contract as router;
        use terraswap_factory::contract as factory;
        use terraswap_pair::contract as pair;
        use terraswap_token::contract as token;
        store!();
    }

    let (trade, setup) = scenario["steps"].as_array().unwrap().split_last().unwrap();
    for step in setup {
        let funds: Vec<Coin> = step
            .get("funds")
            .map(|v| serde_json::from_value(v.clone()).unwrap())
            .unwrap_or_default();
        let sender = Addr::unchecked(step["sender"].as_str().unwrap());
        if let Some(id) = step["code"].as_u64() {
            app.instantiate_contract(id, sender, &step["msg"], &funds, "gallery", None)
                .unwrap();
        } else {
            app.execute_contract(
                sender,
                Addr::unchecked(step["address"].as_str().unwrap()),
                &step["msg"],
                &funds,
            )
            .unwrap();
        }
    }
    (app, trade.clone())
}

fn asset(denom: &str, amount: u128) -> Value {
    json!({"info":{"native_token":{"denom":denom}},"amount":amount.to_string()})
}

fn snapshot(app: &App) -> Value {
    let mut result = vec![];
    for pair in ["contract1", "contract3"] {
        result.push(
            app.wrap()
                .query_wasm_smart::<Value>(pair, &json!({"pool":{}}))
                .unwrap(),
        );
    }
    for name in ["alice", "bob", "carol", "dana", "contract5"] {
        result.push(json!(app.wrap().query_all_balances(name).unwrap()));
        result.push(
            app.wrap()
                .query_wasm_smart("contract2", &json!({"balance":{"address":name}}))
                .unwrap(),
        );
    }
    Value::Array(result)
}

#[test]
fn native_route_and_commission_rounding() {
    let run = |port| {
        let (mut app, trade) = setup(port);
        // A gross output of exactly 1000 triggers the reciprocal check in 0.2.0.
        let quote: Value = app
            .wrap()
            .query_wasm_smart(
                "contract1",
                &json!({"simulation":{"offer_asset":asset("uaaa",1002)}}),
            )
            .unwrap();
        assert_eq!(quote["commission_amount"], "4");
        assert_eq!(quote["return_amount"], "996");
        let from = Addr::unchecked(trade["sender"].as_str().unwrap());
        let to = Addr::unchecked(trade["address"].as_str().unwrap());
        let funds: Vec<Coin> = serde_json::from_value(trade["funds"].clone()).unwrap();
        let before = snapshot(&app);
        let mut rejected = trade["msg"].clone();
        rejected["execute_swap_operations"]["minimum_receive"] = json!("993");
        app.execute_contract(from.clone(), to.clone(), &rejected, &funds)
            .unwrap_err();
        assert_eq!(snapshot(&app), before);
        app.execute_contract(from, to, &trade["msg"], &funds)
            .unwrap();
        assert_eq!(
            app.wrap()
                .query_balance("bob", "uccc")
                .unwrap()
                .amount
                .u128(),
            10992
        );
        (quote, snapshot(&app))
    };
    assert_eq!(run(false), run(true));
}

#[test]
fn deposit_refund_and_withdrawal_minimum() {
    let run = |port| {
        let (mut app, _) = setup(port);
        let user = Addr::unchecked("dana");
        let pair = Addr::unchecked("contract1");
        let lp = Addr::unchecked("contract2");
        let deposit = |limit: &str| {
            json!({"provide_liquidity":{
            "assets":[asset("ubbb",150000),asset("uaaa",100000)],"slippage_tolerance":limit}})
        };
        let funds = app.wrap().query_all_balances(&user).unwrap();
        let before = snapshot(&app);
        app.execute_contract(user.clone(), pair.clone(), &deposit("0.3"), &funds)
            .unwrap_err();
        assert_eq!(snapshot(&app), before);
        app.execute_contract(user.clone(), pair.clone(), &deposit("0.4"), &funds)
            .unwrap();
        assert_eq!(
            app.wrap().query_all_balances(&user).unwrap(),
            vec![coin(50000, "ubbb")]
        );
        let funded = snapshot(&app);
        let withdraw = |minimum| {
            let hook = json!({"withdraw_liquidity":{"min_assets":[asset("uaaa",minimum),asset("ubbb",55000)]}});
            json!({"send":{"contract":pair,"amount":"55000","msg":to_json_binary(&hook).unwrap()}})
        };
        app.execute_contract(user.clone(), lp.clone(), &withdraw(55001), &[])
            .unwrap_err();
        assert_eq!(snapshot(&app), funded);
        app.execute_contract(user.clone(), lp, &withdraw(55000), &[])
            .unwrap();
        assert_eq!(
            app.wrap().query_all_balances(&user).unwrap(),
            vec![coin(55000, "uaaa"), coin(105000, "ubbb")]
        );
        (funded, snapshot(&app))
    };
    assert_eq!(run(false), run(true));
}

#[test]
fn non_expiring_allowance() {
    let run = |port| {
        let (mut app, _) = setup(port);
        let user = Addr::unchecked("alice");
        let bob = Addr::unchecked("bob");
        let token = Addr::unchecked("contract2");
        let increase =
            json!({"increase_allowance":{"spender":bob,"amount":"100","expires":{"never":{}}}});
        let transfer = json!({"transfer_from":{"owner":user,"recipient":bob,"amount":"30"}});
        let decrease = json!({"decrease_allowance":{"spender":bob,"amount":"20"}});
        for (actor, msg) in [(&user, increase), (&bob, transfer), (&user, decrease)] {
            app.execute_contract(actor.clone(), token.clone(), &msg, &[])
                .unwrap();
        }
        let allowance: Value = app
            .wrap()
            .query_wasm_smart(token, &json!({"allowance":{"owner":user,"spender":bob}}))
            .unwrap();
        assert_eq!(allowance, json!({"allowance":"50","expires":{"never":{}}}));
        snapshot(&app)
    };
    assert_eq!(run(false), run(true));
}

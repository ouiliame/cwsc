use cosmwasm_std::{coin, coins, Addr, Empty, Uint128};
use cw_multi_test::{App, Contract, ContractWrapper, Executor};
use serde_json::{json, Value};
use terraswap::router::SimulateSwapOperationsResponse;
use terraswap_factory::contract as factory;
use terraswap_pair::contract as pair;
use terraswap_token::contract as token;

// Real upstream factory, pools and CW20 contracts. Only the router changes.
fn swap(router: Box<dyn Contract<Empty>>) -> (Uint128, Uint128) {
    let alice = Addr::unchecked("alice");
    let bob = Addr::unchecked("bob");
    let mut app = App::new(|router, _, store| {
        router
            .bank
            .init_balance(
                store,
                &alice,
                vec![coin(2_000_000, "uluna"), coin(2_000_000, "uusd")],
            )
            .unwrap();
        router
            .bank
            .init_balance(store, &bob, coins(10_000, "uusd"))
            .unwrap();
    });
    let token_id = app.store_code(Box::new(ContractWrapper::new(
        token::execute,
        |deps, env, info, msg: Value| -> cosmwasm_std::StdResult<_> {
            let init = cosmwasm_std::from_json(cosmwasm_std::to_json_binary(&msg)?)?;
            token::instantiate(deps, env, info, init)
                .map_err(|e| cosmwasm_std::StdError::generic_err(e.to_string()))
        },
        token::query,
    )));
    let pair_id = app.store_code(Box::new(
        ContractWrapper::new(pair::execute, pair::instantiate, pair::query).with_reply(pair::reply),
    ));
    let factory_id = app.store_code(Box::new(
        ContractWrapper::new(factory::execute, factory::instantiate, factory::query)
            .with_reply(factory::reply),
    ));
    let router_id = app.store_code(router);
    let factory = app
        .instantiate_contract(
            factory_id,
            alice.clone(),
            &json!({
                "token_code_id":token_id, "pair_code_id":pair_id
            }),
            &[],
            "factory",
            None,
        )
        .unwrap();
    let router = app
        .instantiate_contract(
            router_id,
            alice.clone(),
            &json!({"terraswap_factory":factory}),
            &[],
            "router",
            None,
        )
        .unwrap();
    let token = app
        .instantiate_contract(
            token_id,
            alice.clone(),
            &json!({
                "name":"Test token","symbol":"TEST","decimals":6,
                "initial_balances":[{"address":alice,"amount":"3000000"}]
            }),
            &[],
            "bridge",
            None,
        )
        .unwrap();
    let token_info = json!({"token":{"contract_addr":token}});
    let native = |denom: &str| json!({"native_token":{"denom":denom}});
    let mut pairs = vec![];
    for denom in ["uluna", "uusd"] {
        app.execute_contract(
            alice.clone(),
            factory.clone(),
            &json!({
                "add_native_token_decimals":{"denom":denom,"decimals":6}
            }),
            &coins(1, denom),
        )
        .unwrap();
        app.execute_contract(
            alice.clone(),
            token.clone(),
            &json!({
                "increase_allowance":{"spender":factory,"amount":"1000000"}
            }),
            &[],
        )
        .unwrap();
        app.execute_contract(
            alice.clone(),
            factory.clone(),
            &json!({
                "create_pair":{"assets":[
                    {"info":native(denom),"amount":"1000000"},
                    {"info":token_info,"amount":"1000000"}
                ]}
            }),
            &coins(1_000_000, denom),
        )
        .unwrap();
        let info: Value = app
            .wrap()
            .query_wasm_smart(
                &factory,
                &json!({
                    "pair":{"asset_infos":[native(denom),token_info]}
                }),
            )
            .unwrap();
        pairs.push(info["contract_addr"].as_str().unwrap().to_owned());
    }
    let operations = json!([
        {"terra_swap":{"offer_asset_info":native("uluna"),"ask_asset_info":token_info}},
        {"terra_swap":{"offer_asset_info":token_info,"ask_asset_info":native("uusd")}}
    ]);
    let quote: SimulateSwapOperationsResponse = app
        .wrap()
        .query_wasm_smart(
            &router,
            &json!({
                "simulate_swap_operations":{"offer_amount":"1000","operations":operations}
            }),
        )
        .unwrap();
    let reverse: SimulateSwapOperationsResponse = app.wrap().query_wasm_smart(&router, &json!({
        "reverse_simulate_swap_operations":{"ask_amount":quote.amount,"operations":operations}
    })).unwrap();
    let now = app.block_info().time.seconds();
    let route = |minimum, deadline| {
        json!({"execute_swap_operations":{
            "operations":operations,"minimum_receive":minimum,"to":bob,"deadline":deadline
        }})
    };
    let snapshot = |app: &App| {
        let pools: Vec<Value> = pairs
            .iter()
            .map(|addr| {
                app.wrap()
                    .query_wasm_smart(addr, &json!({"pool":{}}))
                    .unwrap()
            })
            .collect();
        let accounts: Vec<_> = [&alice, &bob, &router]
            .iter()
            .map(|addr| app.wrap().query_all_balances(*addr).unwrap())
            .collect();
        (pools, accounts)
    };
    let funds = coins(1000, "uluna");
    let before = snapshot(&app);
    let high = quote.amount + Uint128::one();
    let err = app
        .execute_contract(
            alice.clone(),
            router.clone(),
            &route(high, now + 60),
            &funds,
        )
        .unwrap_err();
    assert!(
        err.root_cause()
            .to_string()
            .contains("minimum receive amount"),
        "{err:#}"
    );
    assert_eq!(snapshot(&app), before);
    app.execute_contract(
        alice.clone(),
        router.clone(),
        &route(quote.amount, now),
        &funds,
    )
    .unwrap_err();
    assert_eq!(snapshot(&app), before);
    app.execute_contract(
        alice,
        router.clone(),
        &route(quote.amount, now + 60),
        &funds,
    )
    .unwrap();
    assert_eq!(
        app.wrap().query_balance(bob, "uusd").unwrap().amount,
        Uint128::new(10_000) + quote.amount
    );
    assert!(app.wrap().query_all_balances(&router).unwrap().is_empty());
    let balance: cw20::BalanceResponse = app
        .wrap()
        .query_wasm_smart(&token, &json!({"balance":{"address":router}}))
        .unwrap();
    assert_eq!(balance.balance, Uint128::zero());
    (quote.amount, reverse.amount)
}

#[test]
fn native_cw20_native_and_rollback() {
    use super::contract as upstream;
    use generated::terraswap_router::contract as port;
    let expected = swap(Box::new(ContractWrapper::new(
        upstream::execute,
        upstream::instantiate,
        upstream::query,
    )));
    let actual = swap(Box::new(ContractWrapper::new(
        port::execute,
        port::instantiate,
        port::query,
    )));
    assert_eq!(actual, expected);
    println!("output {}, reverse quote {}", actual.0, actual.1);
}

#[test]
fn version_and_layout_guards() {
    use cosmwasm_std::{
        from_json,
        testing::{mock_dependencies, mock_env, mock_info},
    };
    use generated::terraswap_router::contract as port;
    let name = "crates.io:terraswap-router";
    let mut deps = mock_dependencies();
    let env = mock_env();
    let owner = mock_info("owner", &[]);
    let init = br#"{"terraswap_factory":"factory"}"#;
    super::contract::instantiate(
        deps.as_mut(),
        env.clone(),
        owner.clone(),
        from_json(init).unwrap(),
    )
    .unwrap();
    cw2::set_contract_version(&mut deps.storage, name, "0.1.0").unwrap();
    assert!(port::migrate(deps.as_mut(), env.clone(), from_json(b"{}").unwrap()).is_err());
    assert_eq!(
        cw2::get_contract_version(&deps.storage).unwrap().version,
        "0.1.0"
    );
    port::instantiate(deps.as_mut(), env.clone(), owner, from_json(init).unwrap()).unwrap();
    for (contract, version) in [("other", "0.1.0"), (name, "0.2.0"), (name, "0.1.0")] {
        cw2::set_contract_version(&mut deps.storage, contract, version).unwrap();
        let result = port::migrate(deps.as_mut(), env.clone(), from_json(b"{}").unwrap());
        assert_eq!(result.is_ok(), contract == name && version == "0.1.0");
    }
    assert_eq!(
        cw2::get_contract_version(&deps.storage).unwrap().version,
        "0.2.0"
    );
}

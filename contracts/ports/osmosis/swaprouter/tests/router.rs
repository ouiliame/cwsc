// Copyright 2021 Osmosis Foundation Ltd. Apache-2.0.
// The upstream declarations run through two contracts in separate local hosts.
mod pools;
use cosmwasm_std::{
    coins, from_json,
    testing::{MockApi, MockStorage},
    Addr, Coin, Decimal, Empty,
};
use cw_multi_test::*;
use osmosis_std::types::osmosis::poolmanager::v1beta1::SwapAmountInRoute;
use serde_json::{json, Value};
use std::str::FromStr;
use swaprouter::msg::{ExecuteMsg, QueryMsg, Slippage};

type Host = App<
    BankKeeper,
    MockApi,
    MockStorage,
    FailingModule<Empty, Empty, Empty>,
    WasmKeeper<Empty, Empty>,
    StakeKeeper,
    DistributionKeeper,
    IbcFailingModule,
    GovFailingModule,
    pools::Pools,
>;

fn routers() -> [Box<dyn Contract<Empty>>; 2] {
    use osmosis_router as port;
    use swaprouter::contract as original;
    [
        Box::new(
            ContractWrapper::new(original::execute, original::instantiate, original::query)
                .with_reply(original::reply),
        ),
        Box::new(
            ContractWrapper::new(port::execute, port::instantiate, port::query)
                .with_reply(port::reply),
        ),
    ]
}

fn setup(contract: Box<dyn Contract<Empty>>, init: Value) -> (Host, Addr) {
    let mut app = AppBuilder::new()
        .with_stargate(pools::Pools)
        .build(|router, _, storage| {
            for id in 1..=3 {
                router
                    .bank
                    .init_balance(
                        storage,
                        &Addr::unchecked(format!("pool{id}")),
                        pools::liquidity(id),
                    )
                    .unwrap();
            }
            let funds = ["uosmo", "uion", "uatom"].map(|denom| Coin::new(1_000_000_000_000, denom));
            router
                .bank
                .init_balance(storage, &Addr::unchecked("trader"), funds.to_vec())
                .unwrap();
        });
    let code = app.store_code(contract);
    let addr = app
        .instantiate_contract(code, Addr::unchecked("owner"), &init, &[], "test", None)
        .unwrap();
    (app, addr)
}

fn balances(app: &Host, address: &Addr) -> Vec<Vec<Coin>> {
    ["trader", address.as_str(), "pool1", "pool2", "pool3"]
        .iter()
        .map(|a| app.wrap().query_all_balances(*a).unwrap())
        .collect()
}

fn route() -> ExecuteMsg {
    ExecuteMsg::SetRoute {
        input_denom: "uosmo".into(),
        output_denom: "uion".into(),
        pool_route: vec![
            SwapAmountInRoute {
                pool_id: 2,
                token_out_denom: "uatom".into(),
            },
            SwapAmountInRoute {
                pool_id: 3,
                token_out_denom: "uion".into(),
            },
        ],
    }
}

fn expected_failure(error: anyhow::Error, upstream: &str, port: bool) {
    let detail = format!("{error:#}");
    // Compare the reason under test, independent of the Go VM prefix and Rust type paths.
    let reason = if upstream.starts_with("type:") && port {
        "StdError"
    } else if upstream.starts_with("type:") {
        "not found"
    } else if upstream.starts_with("dispatch:") {
        "calculated amount is lesser than min amount"
    } else if let Some(s) = upstream.strip_prefix("Invalid Pool Route: \"") {
        s.split('"').next().unwrap()
    } else {
        upstream.split(':').next().unwrap()
    };
    assert!(detail.contains(reason), "expected {reason}, got {detail}");
}

fn compare(msg: ExecuteMsg, sender: &str, funds: &[Coin], failure: Option<&str>) {
    let wire = serde_json::to_value(&msg).unwrap();
    // Canonical public JSON must also round-trip through the generated type.
    let decoded: generated::swap_router::msg::ExecuteMsg = from_json(wire.to_string()).unwrap();
    assert_eq!(serde_json::to_value(decoded).unwrap(), wire);
    let mut results = vec![];
    for (i, contract) in routers().into_iter().enumerate() {
        let (mut app, addr) = setup(contract, json!({"owner":"owner"}));
        if matches!(msg, ExecuteMsg::Swap { route: None, .. }) {
            app.execute_contract(Addr::unchecked("owner"), addr.clone(), &route(), &[])
                .unwrap();
        }
        let before = balances(&app, &addr);
        let result = app.execute_contract(Addr::unchecked(sender), addr.clone(), &wire, funds);
        if let Some(expected) = failure {
            expected_failure(result.unwrap_err(), expected, i == 1);
            assert_eq!(before, balances(&app, &addr));
            assert!(app
                .wrap()
                .query_wasm_raw(&addr, b"pending")
                .unwrap()
                .is_none());
            continue;
        }
        let response = result.unwrap();
        match &msg {
            ExecuteMsg::SetRoute {
                input_denom,
                output_denom,
                pool_route,
            } => {
                let query = QueryMsg::GetRoute {
                    input_denom: input_denom.clone(),
                    output_denom: output_denom.clone(),
                };
                let data: Value = app.wrap().query_wasm_smart(&addr, &query).unwrap();
                assert_eq!(data, json!({"pool_route":pool_route}));
            }
            ExecuteMsg::Swap {
                input_coin,
                output_denom,
                slippage,
                ..
            } => {
                let get = |denom: &str| {
                    app.wrap()
                        .query_balance(sender, denom)
                        .unwrap()
                        .amount
                        .u128()
                };
                assert!(get(&input_coin.denom) < 1_000_000_000_000);
                assert!(get(output_denom) > 1_000_000_000_000);
                let data: Value = from_json(response.data.as_ref().unwrap()).unwrap();
                assert_eq!(
                    data,
                    json!({"original_sender":sender,"token_out_denom":output_denom,
                    "amount":(get(output_denom)-1_000_000_000_000).to_string()})
                );
                if matches!(slippage, Slippage::Twap { .. }) {
                    assert!(response.has_event(
                        &cosmwasm_std::Event::new("mock_pool").add_attribute("minimum", "475")
                    ));
                }
                assert!(app
                    .wrap()
                    .query_wasm_raw(&addr, b"pending")
                    .unwrap()
                    .is_none());
            }
            _ => unreachable!(),
        }
        results.push((response.data, response.events, balances(&app, &addr)));
    }
    if failure.is_none() {
        assert_eq!(results[0], results[1]);
    }
}

macro_rules! test_set_route {
    ($name:ident should succeed, sender = Owner, msg = $msg:expr) => {
        #[test]
        fn $name() {
            compare($msg, "owner", &[], None)
        }
    };
    ($name:ident should failed_with $err:expr, sender = $who:ident, msg = $msg:expr) => {
        #[test]
        fn $name() {
            let sender = if stringify!($who) == "Owner" {
                "owner"
            } else {
                "trader"
            };
            compare($msg, sender, &[], Some($err))
        }
    };
}
macro_rules! test_swap {
    ($name:ident should succeed, msg = $msg:expr, funds: $funds:expr) => {
        #[test]
        fn $name() {
            compare($msg, "trader", &$funds, None)
        }
    };
    ($name:ident should failed_with $err:expr, msg = $msg:expr, funds: $funds:expr) => {
        #[test]
        fn $name() {
            compare($msg, "trader", &$funds, Some($err))
        }
    };
}
include!("../build/set_route.rs");
include!("../build/swap.rs");

// Run the upstream unit tests against the generated entry points too.
mod contract {
    pub use osmosis_router::*;
}
mod msg {
    pub use generated::swap_router::msg::*;
    pub use swaprouter::msg::GetOwnerResponse;
}
#[allow(deprecated)]
mod ownership {
    include!("../build/original/src/contract_tests.rs");
}

#[test]
fn caller_supplied_route_and_default_window() {
    let ExecuteMsg::SetRoute { pool_route, .. } = route() else {
        unreachable!()
    };
    compare(
        ExecuteMsg::Swap {
            input_coin: Coin::new(1000, "uosmo"),
            output_denom: "uion".into(),
            slippage: Slippage::Twap {
                window_seconds: None,
                slippage_percentage: Decimal::from_str("5").unwrap(),
            },
            route: Some(pool_route),
        },
        "trader",
        &coins(1000, "uosmo"),
        None,
    );
}

#[test]
fn collect_above_reserve() {
    use pool_order::pool_order::contract as order;
    let (mut app, addr) = setup(
        Box::new(ContractWrapper::new(
            order::execute,
            order::instantiate,
            order::query,
        )),
        json!({}),
    );
    let swap = json!({"swap":{"routes":[{"pool_id":1,"token_out_denom":"uion"}],
        "token_in":{"denom":"uosmo","amount":"1000"},"minimum":"999"}});
    let collect = json!({"collect":{"denom":"uion","reserve":"75"}});
    app.send_tokens(
        Addr::unchecked("trader"),
        addr.clone(),
        &coins(1000, "uosmo"),
    )
    .unwrap();
    for msg in [&swap, &collect] {
        app.execute_contract(Addr::unchecked("trader"), addr.clone(), msg, &[])
            .unwrap_err();
        app.execute_contract(Addr::unchecked("owner"), addr.clone(), msg, &[])
            .unwrap();
    }
    assert_eq!(
        app.wrap().query_all_balances(&addr).unwrap(),
        coins(75, "uion")
    );
    assert_eq!(
        app.wrap().query_all_balances("owner").unwrap(),
        coins(925, "uion")
    );
    app.execute_contract(Addr::unchecked("owner"), addr, &collect, &[])
        .unwrap_err();
}

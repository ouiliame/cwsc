// SPDX-License-Identifier: GPL-3.0-only
// CWScript adaptation, 2026-12-22. Astroport, astroport-fi/astroport-core
// e5193b3903f01324424395022126d4e66258f887. See README.md for differences.
#![cfg(test)]
#![allow(unused_imports, dead_code, unexpected_cfgs, deprecated)]

#[path = "../build/factory_original.rs"]
mod factory_original;
#[path = "../build/factory_port.rs"]
mod factory_port;
#[path = "../build/router_original.rs"]
mod router_original;
#[path = "../build/router_port.rs"]
mod router_port;

#[path = "../build/upstream/contracts/pair_stable/src/mock_querier.rs"]
mod stable_mock;
#[path = "../build/upstream/contracts/pair/src/mock_querier.rs"]
mod xyk_mock;

// Keep the original messages, mock queriers, protobuf reply and assertions.
// Adapt direct Rust helper calls to the generated JSON interface.
macro_rules! fixtures {
    ($mock:ident, $tests:literal) => {
        use super::$mock::mock_dependencies;
        use astroport::asset::{Asset, AssetInfo};
        use astroport::pair::{InstantiateMsg, PoolResponse, StablePoolParams};
        use cosmwasm_std::testing::{mock_env, mock_info, MOCK_CONTRACT_ADDR};
        use cosmwasm_std::*;
        use prost::Message;
        include!($tests);
    };
}

mod xyk_original {
    use astroport_pair::contract::*;
    fixtures!(xyk_mock, "../build/pair_tests.rs");
}
mod stable_original {
    use astroport_pair_stable::contract::*;
    fixtures!(stable_mock, "../build/pair_stable_tests.rs");
}

macro_rules! adapter {
    ($module:ident) => {
        use contract::reply;
        use $module::$module::{contract, implementation::assert_max_spread};

        fn instantiate(
            deps: DepsMut,
            env: Env,
            info: MessageInfo,
            msg: InstantiateMsg,
        ) -> anyhow::Result<Response> {
            Ok(contract::instantiate(
                deps,
                env,
                info,
                from_json(to_json_binary(&msg)?)?,
            )?)
        }
        fn query_pool(deps: Deps) -> anyhow::Result<PoolResponse> {
            Ok(from_json(contract::query(
                deps,
                mock_env(),
                from_json(br#"{"pool":{}}"#)?,
            )?)?)
        }
        fn query_share(deps: Deps, amount: Uint128) -> anyhow::Result<Vec<Asset>> {
            let msg = astroport::pair::QueryMsg::Share { amount };
            Ok(from_json(contract::query(
                deps,
                mock_env(),
                from_json(to_json_binary(&msg)?)?,
            )?)?)
        }
    };
}

mod xyk_port {
    adapter!(astro_xyk);
    fixtures!(xyk_mock, "../build/pair_tests.rs");

    fn compute_swap(
        x: Uint128,
        y: Uint128,
        offer: Uint128,
        fee: Decimal,
    ) -> StdResult<(Uint128, Uint128, Uint128)> {
        let q = astro_xyk::astro_xyk::implementation::compute_swap(x, y, offer, fee, 0)
            .map_err(|e| StdError::generic_err(e.to_string()))?;
        Ok((q.return_amount, q.spread_amount, q.commission_amount))
    }
}

mod stable_port {
    adapter!(astro_stable);
    fixtures!(stable_mock, "../build/pair_stable_tests.rs");
}
mod route;
mod staking;

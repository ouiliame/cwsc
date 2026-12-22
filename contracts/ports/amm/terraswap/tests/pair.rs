// SPDX-License-Identifier: MIT
// Copyright (c) 2020 Terraform Labs, PTE.
// Copyright (c) 2023 William Chen
// Adapted from Terraform Labs and DELIGHT LABS, terraswap/terraswap
// 0765e9144ebf20da97387a20c9f87d754dc17a34 and the CWScript TerraSwap example.

use cosmwasm_std::{from_json, testing::MOCK_CONTRACT_ADDR, to_json_binary, Decimal, Uint128};
use terraswap::{
    asset::{Asset, AssetInfo},
    mock_querier::mock_dependencies,
};

mod original {
    use super::*;
    use terraswap_pair::contract::{assert_deadline, assert_max_spread, assert_minimum_assets};
    // The native error enum is private. Check the exact name of its variant.
    include!("../build/original_pair.rs");
}

mod port {
    use super::*;
    use implementation::assert_deadline;
    use route_pair::route_pair::{error::ContractError, implementation};

    fn assert_max_spread(
        price: Option<Decimal>,
        limit: Option<Decimal>,
        offer: Asset,
        paid: Asset,
        spread: Uint128,
        from: u8,
        to: u8,
    ) -> Result<(), ContractError> {
        implementation::assert_max_spread(price, limit, offer.amount, paid.amount, spread, from, to)
    }
    fn assert_minimum_assets(
        refunds: Vec<Asset>,
        minimum: Option<[Asset; 2]>,
    ) -> Result<(), ContractError> {
        implementation::assert_minimum_assets(
            from_json(to_json_binary(&refunds)?)?,
            from_json(to_json_binary(&minimum)?)?,
        )
    }
    include!("../build/port_pair.rs");
}

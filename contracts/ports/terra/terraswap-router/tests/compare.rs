#![cfg(test)]
#![allow(deprecated, dead_code, unexpected_cfgs)]

// Both test modules use the original mock querier, input types and assertions.
// The expected swap messages in both come from the upstream operations module.
#[path = "../build/upstream/contracts/terraswap_router/src/contract.rs"]
mod contract;
#[path = "../build/upstream/contracts/terraswap_router/src/operations.rs"]
mod operations;
#[path = "../build/upstream/contracts/terraswap_router/src/testing/tests.rs"]
mod original;
#[path = "../build/upstream/contracts/terraswap_router/src/state.rs"]
mod state;
#[path = "../build/port_tests.rs"]
mod translated;

mod port {
    use cosmwasm_std::{
        from_json, to_json_binary, Binary, Deps, DepsMut, Env, MessageInfo, Response, StdError,
        StdResult,
    };
    use generated::terraswap_router::{contract, error::ContractError, implementation};
    use terraswap::asset::AssetInfo;
    use terraswap::router::{ExecuteMsg, InstantiateMsg, QueryMsg, SwapOperation};

    fn error(e: ContractError) -> StdError {
        match e {
            ContractError::StdError(inner) => inner,
            ContractError::Message(s) => StdError::generic_err(s),
        }
    }

    pub fn instantiate(
        deps: DepsMut,
        env: Env,
        info: MessageInfo,
        msg: InstantiateMsg,
    ) -> StdResult<Response> {
        contract::instantiate(deps, env, info, from_json(to_json_binary(&msg)?)?).map_err(error)
    }
    pub fn execute(
        deps: DepsMut,
        env: Env,
        info: MessageInfo,
        msg: ExecuteMsg,
    ) -> StdResult<Response> {
        contract::execute(deps, env, info, from_json(to_json_binary(&msg)?)?).map_err(error)
    }
    pub fn query(deps: Deps, env: Env, msg: QueryMsg) -> StdResult<Binary> {
        contract::query(deps, env, from_json(to_json_binary(&msg)?)?).map_err(error)
    }
    fn assert_operations(operations: &[SwapOperation]) -> StdResult<()> {
        implementation::validate(from_json(to_json_binary(operations)?)?).map_err(error)
    }

    include!("../build/validation.rs");
}

mod transactions;

#[path = "../../ticket-denom/tests/wire.rs"]
mod tickets;

// CWScript currently emits QueryRequest::Custom for typed host queries.
// Osmosis takes the identical path and protobuf bytes inside Stargate.
use cosmwasm_std::*;
use swap_router::swap_router::{contract, error::ContractError, msg::*, types::PoolQuery};

struct Stargate<'a>(QuerierWrapper<'a>);

impl Querier for Stargate<'_> {
    fn raw_query(&self, request: &[u8]) -> QuerierResult {
        let Ok(QueryRequest::Custom(PoolQuery { path, data })) =
            from_json::<QueryRequest<PoolQuery>>(request)
        else {
            return self.0.raw_query(request);
        };
        match to_json_vec(&QueryRequest::<Empty>::Stargate { path, data }) {
            Ok(bytes) => self.0.raw_query(&bytes),
            Err(err) => SystemResult::Err(SystemError::InvalidRequest {
                error: err.to_string(),
                request: request.into(),
            }),
        }
    }
}

fn with_queries<T>(deps: DepsMut, call: impl FnOnce(DepsMut<PoolQuery>) -> T) -> T {
    call(DepsMut {
        storage: deps.storage,
        api: deps.api,
        querier: QuerierWrapper::new(&Stargate(deps.querier)),
    })
}

#[entry_point]
pub fn instantiate(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    msg: InstantiateMsg,
) -> Result<Response, ContractError> {
    with_queries(deps, |d| contract::instantiate(d, env, info, msg))
}

#[entry_point]
pub fn execute(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    msg: ExecuteMsg,
) -> Result<Response, ContractError> {
    with_queries(deps, |d| contract::execute(d, env, info, msg))
}

#[entry_point]
pub fn query(deps: Deps, env: Env, msg: QueryMsg) -> Result<Binary, ContractError> {
    contract::query(
        Deps {
            storage: deps.storage,
            api: deps.api,
            querier: QuerierWrapper::new(&Stargate(deps.querier)),
        },
        env,
        msg,
    )
}

#[entry_point]
pub fn reply(deps: DepsMut, env: Env, msg: Reply) -> Result<Response, ContractError> {
    with_queries(deps, |d| contract::reply(d, env, msg))
}

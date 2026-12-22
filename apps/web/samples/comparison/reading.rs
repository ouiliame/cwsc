use cosmwasm_schema::cw_serde;
use cosmwasm_std::{
    entry_point, to_json_binary, Binary, Deps, DepsMut, Env, MessageInfo, Response, StdResult,
};
use cw_storage_plus::Item;

const VALUE: Item<u32> = Item::new("value");

#[cw_serde]
pub struct InstantiateMsg {
    pub initial: u32,
}

#[cw_serde]
pub enum QueryMsg {
    Above { limit: u32 },
}

#[entry_point]
pub fn instantiate(
    deps: DepsMut,
    _: Env,
    _: MessageInfo,
    msg: InstantiateMsg,
) -> StdResult<Response> {
    VALUE.save(deps.storage, &msg.initial)?;
    Ok(Response::new())
}

#[entry_point]
pub fn query(deps: Deps, _: Env, msg: QueryMsg) -> StdResult<Binary> {
    match msg {
        QueryMsg::Above { limit } => to_json_binary(&(VALUE.load(deps.storage)? > limit)),
    }
}

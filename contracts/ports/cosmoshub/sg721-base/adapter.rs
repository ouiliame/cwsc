// These checks belong to the public entry points. The interpreter uses mock contracts.
use collection::collection::{
    contract,
    error::ContractError,
    msg::{ExecuteMsg, InstantiateMsg},
};
use cosmwasm_std::{entry_point, DepsMut, Env, MessageInfo, Response};
use url::Url;

// CWFiddle shows these fields as named events. SG721 clients read them
// as response attributes, except for the dedicated collection events.
fn attributes(mut response: Response) -> Response {
    response.events.retain(|event| {
        if event.ty.starts_with("attr_") {
            response.attributes.extend(event.attributes.iter().cloned());
            false
        } else {
            true
        }
    });
    response
}

fn url(text: &str) -> Result<Url, ContractError> {
    Url::parse(text).map_err(|e| ContractError::Message(e.to_string()))
}

#[entry_point]
pub fn instantiate(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    msg: InstantiateMsg,
) -> Result<Response, ContractError> {
    deps.querier
        .query_wasm_contract_info(info.sender.clone())
        .map_err(|_| ContractError::Message("Unauthorized".into()))?;
    let image = url(&msg.collection_info.image)?;
    if let Some(link) = &msg.collection_info.external_link {
        url(link)?;
    }
    let mut response = attributes(contract::instantiate(deps, env, info, msg)?);
    if let Some(attr) = response.attributes.iter_mut().find(|a| a.key == "image") {
        attr.value = image.into();
    }
    Ok(response
        .add_attribute("contract_name", "cwscript:sg721-base")
        .add_attribute("contract_version", env!("CARGO_PKG_VERSION")))
}

#[entry_point]
pub fn execute(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    msg: ExecuteMsg,
) -> Result<Response, ContractError> {
    if let ExecuteMsg::UpdateCollectionInfo { collection_info } = &msg {
        if let Some(image) = &collection_info.image {
            url(image)?;
        }
        if let Some(link) = &collection_info.external_link {
            url(link)?;
        }
    }
    contract::execute(deps, env, info, msg).map(attributes)
}

#[entry_point]
pub fn query(
    deps: cosmwasm_std::Deps,
    env: Env,
    msg: collection::collection::msg::QueryMsg,
) -> Result<cosmwasm_std::Binary, ContractError> {
    contract::query(deps, env, msg)
}

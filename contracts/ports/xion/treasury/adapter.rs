// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Burnt Labs
// 1.5 host adapter for the CWScript port. The gRPC wire format needs a 2.0+ host.
use cosmwasm_std::{
    entry_point, from_json, to_json_binary, Binary, ContractResult, Deps, DepsMut, Env,
    MessageInfo, Querier, QuerierResult, QuerierWrapper, QueryRequest, Response, StdError,
    StdResult, SystemResult, Timestamp,
};
use sdk::{
    cosmos::{
        authz::v1beta1::{QueryGrantsRequest, QueryGrantsResponse},
        feegrant::v1beta1::{
            AllowedMsgAllowance, BasicAllowance, PeriodicAllowance, QueryAllowanceRequest,
        },
    },
    prost::Message,
    xion::v1::{AuthzAllowance, ContractsAllowance, MultiAnyAllowance},
    Any,
};
use treasury::treasury::{
    contract,
    error::ContractError,
    msg::{ExecuteMsg, InstantiateMsg, MigrateMsg, QueryMsg},
    types::{Envelope, Existing, Grants, Params, TreasuryQuery},
};

// Let static checkers reject hosts without the required query ABI.
#[no_mangle]
pub extern "C" fn requires_cosmwasm_2_0() {}

fn validate(params: &Params) -> StdResult<()> {
    for link in [&params.redirect_url, &params.icon_url] {
        url::Url::parse(link).map_err(|e| StdError::generic_err(e.to_string()))?;
    }
    serde_json::from_str::<serde_json::Value>(&params.metadata)
        .map_err(|e| StdError::generic_err(e.to_string()))?;
    Ok(())
}

fn decode<M: Message + Default>(bytes: &[u8]) -> StdResult<M> {
    M::decode(bytes).map_err(|e| StdError::parse_err("protobuf", e.to_string()))
}

// Adapted from src/grant/allowance.rs. Cap recursion on nested protobuf envelopes.
fn format(
    mut any: Any,
    grantee: &str,
    expiry: &Option<sdk::Timestamp>,
    depth: u8,
) -> StdResult<Any> {
    if depth == 0 {
        return Err(StdError::generic_err("Allowance nesting limit"));
    }
    let missing = || StdError::generic_err("allowance unset");
    let inner = |value: Option<Any>| {
        format(value.ok_or_else(missing)?, grantee, expiry, depth - 1).map(Some)
    };
    let bytes = &any.value;
    any.value = match any.type_url.as_str() {
        "/cosmos.feegrant.v1beta1.BasicAllowance" => {
            if expiry.is_none() {
                return Ok(any);
            }
            let mut item: BasicAllowance = decode(bytes)?;
            item.expiration = expiry.clone();
            item.encode_to_vec()
        }
        "/cosmos.feegrant.v1beta1.PeriodicAllowance" => {
            if expiry.is_none() {
                return Ok(any);
            }
            let mut item: PeriodicAllowance = decode(bytes)?;
            item.basic.as_mut().ok_or_else(missing)?.expiration = expiry.clone();
            item.encode_to_vec()
        }
        "/cosmos.feegrant.v1beta1.AllowedMsgAllowance" => {
            let mut item: AllowedMsgAllowance = decode(bytes)?;
            item.allowance = inner(item.allowance)?;
            item.encode_to_vec()
        }
        "/xion.v1.AuthzAllowance" => {
            let mut item: AuthzAllowance = decode(bytes)?;
            item.allowance = inner(item.allowance)?;
            item.authz_grantee = grantee.to_owned();
            item.encode_to_vec()
        }
        "/xion.v1.ContractsAllowance" => {
            let mut item: ContractsAllowance = decode(bytes)?;
            item.allowance = inner(item.allowance)?;
            item.encode_to_vec()
        }
        "/xion.v1.MultiAnyAllowance" => {
            let mut item: MultiAnyAllowance = decode(bytes)?;
            item.allowances = item
                .allowances
                .into_iter()
                .map(|a| format(a, grantee, expiry, depth - 1))
                .collect::<StdResult<_>>()?;
            item.encode_to_vec()
        }
        _ => return Err(StdError::generic_err("invalid allowance type")),
    };
    Ok(any)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "snake_case")]
enum HostQuery<'a> {
    Grpc { path: &'a str, data: Binary },
}

struct Host<'a> {
    querier: QuerierWrapper<'a>,
    time: Timestamp,
}
impl Host<'_> {
    fn grpc(&self, path: &str, msg: impl Message) -> StdResult<Binary> {
        let req = to_json_binary(&HostQuery::Grpc {
            path,
            data: msg.encode_to_vec().into(),
        })?;
        match self.querier.raw_query(&req) {
            SystemResult::Ok(ContractResult::Ok(data)) => Ok(data),
            SystemResult::Ok(ContractResult::Err(err)) => Err(StdError::generic_err(err)),
            SystemResult::Err(err) => Err(StdError::generic_err(err.to_string())),
        }
    }

    fn lookup(&self, msg: TreasuryQuery) -> StdResult<Binary> {
        match msg {
            TreasuryQuery::Grants {
                granter,
                grantee,
                msg_type_url,
            } => {
                let bytes = self.grpc(
                    "/cosmos.authz.v1beta1.Query/Grants",
                    QueryGrantsRequest {
                        granter: granter.into_string(),
                        grantee: grantee.into_string(),
                        msg_type_url,
                        pagination: None,
                    },
                )?;
                let reply: QueryGrantsResponse = decode(&bytes)?;
                let authorization = reply
                    .grants
                    .into_iter()
                    .next()
                    .map(|g| {
                        g.authorization
                            .map(|a| Envelope {
                                type_url: a.type_url,
                                value: a.value.into(),
                            })
                            .ok_or_else(|| StdError::generic_err("missing grant authorization"))
                    })
                    .transpose()?;
                to_json_binary(&Grants { authorization })
            }
            TreasuryQuery::Existing { granter, grantee } => {
                let data = self
                    .grpc(
                        "/cosmos.feegrant.v1beta1.Query/Allowance",
                        QueryAllowanceRequest {
                            granter: granter.into_string(),
                            grantee: grantee.into_string(),
                        },
                    )
                    .unwrap_or_default();
                to_json_binary(&Existing {
                    found: !data.is_empty(),
                })
            }
            TreasuryQuery::Format {
                allowance,
                grantee,
                expiration,
            } => {
                let expiry = expiration.map(|s| sdk::Timestamp {
                    seconds: self.time.seconds() as i64 + s as i64,
                    nanos: self.time.subsec_nanos() as i32,
                });
                let msg = Any {
                    type_url: allowance.type_url,
                    value: allowance.value.to_vec(),
                };
                let result = format(msg, grantee.as_str(), &expiry, 16)?;
                to_json_binary(&Envelope {
                    type_url: result.type_url,
                    value: result.value.into(),
                })
            }
        }
    }
}

impl Querier for Host<'_> {
    fn raw_query(&self, input: &[u8]) -> QuerierResult {
        match from_json::<QueryRequest<TreasuryQuery>>(input) {
            Ok(QueryRequest::Custom(msg)) => SystemResult::Ok(self.lookup(msg).into()),
            _ => self.querier.raw_query(input),
        }
    }
}

#[entry_point]
pub fn instantiate(
    deps: DepsMut<TreasuryQuery>,
    env: Env,
    info: MessageInfo,
    msg: InstantiateMsg,
) -> Result<Response, ContractError> {
    validate(&msg.params)?;
    contract::instantiate(deps, env, info, msg)
}

#[entry_point]
pub fn execute(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    msg: ExecuteMsg,
) -> Result<Response, ContractError> {
    if let ExecuteMsg::UpdateParams { params } = &msg {
        validate(params)?;
    }
    let host = Host {
        querier: deps.querier,
        time: env.block.time,
    };
    let bridged = DepsMut {
        storage: deps.storage,
        api: deps.api,
        querier: QuerierWrapper::new(&host),
    };
    contract::execute(bridged, env, info, msg)
}

#[entry_point]
pub fn query(deps: Deps<TreasuryQuery>, env: Env, msg: QueryMsg) -> Result<Binary, ContractError> {
    contract::query(deps, env, msg)
}

#[entry_point]
pub fn migrate(
    deps: DepsMut<TreasuryQuery>,
    env: Env,
    msg: MigrateMsg,
) -> Result<Response, ContractError> {
    contract::migrate(deps, env, msg)
}

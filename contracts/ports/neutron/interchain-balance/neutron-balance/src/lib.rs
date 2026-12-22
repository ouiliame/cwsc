// Copyright Neutron. Apache-2.0. Adapted for the CWScript 1.5 entry points.
// Only the bank-key codec and the two host read operations live here.
use balance_query::balance_query::{contract, error::ContractError, msg::*, types::*};
use bech32::FromBase32;
use cosmwasm_std::*;
use prost::Message;
use serde::Serialize;

// Selected fields of neutron-std b0bb1c99's interchainqueries messages.
#[derive(Clone, PartialEq, Message)]
struct Registered {
    #[prost(message, optional, tag = "1")]
    query: Option<Metadata>,
}
#[derive(Clone, PartialEq, Message)]
struct Metadata {
    #[prost(uint64, tag = "1")]
    id: u64,
    #[prost(string, tag = "3")]
    query_type: String,
    #[prost(uint64, tag = "8")]
    local_height: u64,
}
#[derive(Clone, PartialEq, Message)]
struct Report {
    #[prost(message, optional, tag = "1")]
    result: Option<Values>,
}
#[derive(Clone, PartialEq, Message)]
struct Values {
    #[prost(message, repeated, tag = "1")]
    entries: Vec<Entry>,
}
#[derive(Clone, PartialEq, Message)]
struct Entry {
    #[prost(bytes, tag = "2")]
    key: Vec<u8>,
    #[prost(bytes, tag = "3")]
    value: Vec<u8>,
}

// The 1.5 library has a raw querier. A host with the newer gRPC route
// accepts this envelope and returns protobuf, as in the SDK's test host.
#[derive(Serialize)]
struct Request {
    grpc: Grpc,
}
#[derive(Serialize)]
struct Grpc {
    path: &'static str,
    data: Binary,
}

struct Interchain<'a>(QuerierWrapper<'a>);
fn invalid(e: impl ToString) -> StdError {
    StdError::generic_err(e.to_string())
}

impl Interchain<'_> {
    fn grpc<T: Message + Default>(&self, path: &'static str, id: u64) -> StdResult<T> {
        let mut data = Vec::new();
        prost::encoding::uint64::encode(1, &id, &mut data);
        let request = Request {
            grpc: Grpc {
                path,
                data: data.into(),
            },
        };
        match self.0.raw_query(&to_json_vec(&request)?) {
            SystemResult::Ok(ContractResult::Ok(bytes)) => {
                T::decode(bytes.as_slice()).map_err(invalid)
            }
            SystemResult::Ok(ContractResult::Err(e)) => Err(invalid(e)),
            SystemResult::Err(e) => Err(invalid(e)),
        }
    }
    fn handle(&self, msg: Host) -> StdResult<Binary> {
        match msg {
            Host::BankKeys { addr, denoms } => {
                let (_, words, _) = bech32::decode(&addr).map_err(invalid)?;
                let account = Vec::<u8>::from_base32(&words).map_err(invalid)?;
                let len = u8::try_from(account.len()).map_err(invalid)?;
                if len == 0 || denoms.is_empty() {
                    return Err(invalid("Empty account or denomination list"));
                }
                let mut keys = Vec::new();
                for denom in denoms {
                    if denom.is_empty() {
                        return Err(invalid("Empty denomination"));
                    }
                    keys.push(Binary::from(
                        [&[2, len][..], &account, denom.as_bytes()].concat(),
                    ));
                }
                to_json_binary(&Keys { keys })
            }
            Host::Read { query_id, keys } => {
                let registered: Registered =
                    self.grpc("/neutron.interchainqueries.Query/RegisteredQuery", query_id)?;
                let meta = registered
                    .query
                    .ok_or_else(|| invalid("Missing registration"))?;
                if meta.id != query_id || meta.query_type != "kv" {
                    return Err(invalid("Wrong registration"));
                }
                let report: Report =
                    self.grpc("/neutron.interchainqueries.Query/QueryResult", query_id)?;
                let entries = report
                    .result
                    .ok_or_else(|| invalid("Missing result"))?
                    .entries;
                if entries.len() != keys.len() {
                    return Err(invalid("Missing balance"));
                }
                let mut coins = Vec::new();
                for (entry, key) in entries.into_iter().zip(keys) {
                    if entry.key != key.as_slice() {
                        return Err(invalid("Unexpected bank key"));
                    }
                    let offset =
                        2 + usize::from(*key.get(1).ok_or_else(|| invalid("Missing length"))?);
                    let denom =
                        std::str::from_utf8(key.get(offset..).ok_or_else(|| invalid("Short key"))?)
                            .map_err(invalid)?;
                    let amount = if entry.value.is_empty() {
                        0
                    } else {
                        std::str::from_utf8(&entry.value)
                            .map_err(invalid)?
                            .parse::<u128>()
                            .map_err(invalid)?
                    };
                    coins.push(coin(amount, denom));
                }
                to_json_binary(&RemoteBalance {
                    balances: Balances { coins },
                    last_submitted_local_height: meta.local_height,
                })
            }
        }
    }
}
impl Querier for Interchain<'_> {
    fn raw_query(&self, request: &[u8]) -> QuerierResult {
        match from_json::<QueryRequest<Host>>(request) {
            Ok(QueryRequest::Custom(msg)) => SystemResult::Ok(self.handle(msg).into()),
            _ => self.0.raw_query(request),
        }
    }
}
fn with_queries<T>(deps: DepsMut, call: impl FnOnce(DepsMut<Host>) -> T) -> T {
    call(DepsMut {
        storage: deps.storage,
        api: deps.api,
        querier: QuerierWrapper::new(&Interchain(deps.querier)),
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
            querier: QuerierWrapper::new(&Interchain(deps.querier)),
        },
        env,
        msg,
    )
}

#[entry_point]
pub fn reply(deps: DepsMut, env: Env, msg: Reply) -> Result<Response, ContractError> {
    with_queries(deps, |d| contract::reply(d, env, msg))
}

#[entry_point]
pub fn sudo(deps: DepsMut, env: Env, msg: SudoMsg) -> Result<Response, ContractError> {
    with_queries(deps, |d| contract::sudo(d, env, msg))
}

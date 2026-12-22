# CWScript to Rust type mapping

These examples show how CWScript declarations map to Rust for cosmwasm-std 1.5. [Types.cws](../contracts/examples/lang-features/src/Types.cws) exercises primitive and composite declarations. [Compiler status](../STATUS.md) describes the limits of expression translation.

## Primitive types

| CWScript | Rust / CosmWasm | Notes |
|----------|-----------------|-------|
| `U8` | `u8` | |
| `U16` | `u16` | |
| `U32` | `u32` | |
| `U64` | `u64` | JSON number |
| `Uint64` | `cosmwasm_std::Uint64` | Decimal string |
| `SignedDecimal256` | `cosmwasm_std::SignedDecimal256` | Signed fixed point with 18 decimal places |
| `U128` | `cosmwasm_std::Uint128` | CosmWasm big integer |
| `U256` | `cosmwasm_std::Uint256` | Wide products use `full_mul`. Narrowing to `Uint128` can fail. |
| `Int` | `i64` | Signed integer |
| `String` | `String` | |
| `Bool` | `bool` | |
| `Addr` | `cosmwasm_std::Addr` | An address field does not validate itself. `Addr.validate!` calls the chain API. |
| `Address` | `cosmwasm_std::Addr` | Alias for `Addr` |
| `Dec` | `cosmwasm_std::Decimal` | Decimal number |
| `Binary` | `cosmwasm_std::Binary` | Raw binary data |
| `Coin` | `cosmwasm_std::Coin` | Amount + denom |
| `None` | `None` (in Option context) | Absence of value |

## Composite types

| CWScript | Rust | Example |
|----------|------|---------|
| `T?` | `Option<T>` | `U128?` → `Option<Uint128>` |
| `[T; N]` | `[T; N]` | `[AssetInfo; 2]` → `[AssetInfo; 2]` |
| `List[T]` | `Vec<T>` | `List[Asset]` → `Vec<Asset>` |
| `#{K => V}` | `std::collections::HashMap<K, V>` | `#{String => U128}` → `HashMap<String, Uint128>` |
| `(T1, T2)` | `(T1, T2)` | Equal element types map to fixed arrays except in storage keys. |

<a name="state-storage-types"></a>

## Storage items and maps

State fields map to `cw-storage-plus` storage types:

| CWScript State | Rust Storage | Example |
|----------------|-------------|---------|
| `name: T` (item) | `Item<T>` | `count: U32` → `pub const COUNT: Item<u32> = Item::new("count");` |
| `name[K]: V` (map) | `Map<K, V>` | `balances[Addr]: U128` → `pub const BALANCES: Map<Addr, Uint128> = Map::new("balances");` |

<a name="state-access-translation"></a>

### Storage access in Rust

| CWScript | Rust |
|----------|------|
| `$state.count` (read) | `COUNT.load(deps.storage)?` |
| `$state.count ?? 0` (default) | `COUNT.may_load(deps.storage)?.unwrap_or(0)` |
| `$state.count = x` (write) | `COUNT.save(deps.storage, &x)?` |
| `$state.count += 1` | `COUNT.update(deps.storage, \|mut c\| -> StdResult<_> { c += 1; Ok(c) })?` |
| `$state.balances[addr]` (map read) | `BALANCES.load(deps.storage, addr.clone())?` |
| `$state.balances[addr] = x` (map write) | `BALANCES.save(deps.storage, addr.clone(), &x)?` |

## Context variable mapping

| CWScript | Rust | Type |
|----------|------|------|
| `$info` | `info` | `cosmwasm_std::MessageInfo` |
| `$info.sender` | `info.sender` | `Addr` |
| `$info.funds` | `info.funds` | `Vec<Coin>` |
| `$env` | `env` | `cosmwasm_std::Env` |
| `$env.contract.address` | `env.contract.address` | `Addr` |
| `$env.block.time` | `env.block.time` | `Timestamp` |
| `$env.block.height` | `env.block.height` | `u64` |
| `$data` | `msg.data` (in Reply) | `Option<Binary>` |
| `$events` | `msg.events` (in Reply) | `Vec<Event>` |
| `$error` | `msg` (in Reply error) | `String` |

<a name="message-type-generation"></a>

## Generated message types

### InstantiateMsg

```cws
#instantiate(count: U32?, owner: Addr?) { ... }
```

Generates:
```rust
#[cw_serde]
pub struct InstantiateMsg {
    pub count: Option<u32>,
    pub owner: Option<Addr>,
}
```

### ExecuteMsg

```cws
exec #increment() { ... }
exec #reset(count: U32?) { ... }
```

Generates:
```rust
#[cw_serde]
pub enum ExecuteMsg {
    Increment {},
    Reset { count: Option<u32> },
}
```

Handler name conversion: `#increment` → `Increment` (snake_case → PascalCase, strip `#`).

### QueryMsg

```cws
query #count() -> U32 { ... }
query #owner() -> Addr { ... }
```

Generates:
```rust
#[cw_serde]
pub enum QueryMsg {
    Count {},
    Owner {},
}
```

<a name="custom-type-generation"></a>

## User-defined types

### Structs

```cws
struct Point { x: Int, y: Int }
```

Generates:
```rust
#[cw_serde]
pub struct Point {
    pub x: i64,
    pub y: i64,
}
```

All CWScript structs automatically derive: `Serialize`, `Deserialize`, `Clone`, `Debug`, `PartialEq`, `JsonSchema` (via `#[cw_serde]`).

### Enums

```cws
enum AssetInfo {
  #Token(contract_addr: String),
  #NativeToken(denom: String)
}
```

Generates:
```rust
#[cw_serde]
pub enum AssetInfo {
    Token { contract_addr: String },
    NativeToken { denom: String },
}
```

Variant name conversion: `#Token` → `Token` (strip `#`).

### Tuple structs

```cws
tuple Pair([Int, String]);
```

Generates:
```rust
#[cw_serde]
pub struct Pair(pub i64, pub String);
```

### Unit structs

```cws
unit Empty;
```

Generates:
```rust
pub struct Empty;
```

### Type aliases

```cws
type Amount = U128;
```

Generates:
```rust
pub type Amount = Uint128;
```

<a name="error-type-generation"></a>

## Contract error types

```cws
error Unauthorized()
error InsufficientFunds(required: U128, available: U128)
```

Generates:
```rust
#[derive(Error, Debug)]
pub enum ContractError {
    #[error("StdError")]
    StdError(#[from] StdError),

    #[error("Unauthorized")]
    Unauthorized {},

    #[error("InsufficientFunds")]
    InsufficientFunds {
        required: Uint128,
        available: Uint128,
    },
}
```

A literal failure such as `fail! "Rejected"` adds a string variant to the contract error enum. The error displays the text of the literal. The generator chooses an unused variant name so that a contract can also declare its own `error Message()`.

<a name="event-type-generation"></a>

## Event types

```cws
event Transfer(from: Addr, to: Addr, amount: U128)
```

Generates:
```rust
pub enum ContractEvent {
    Transfer { from: Addr, to: Addr, amount: Uint128 },
}
```

## Cross-contract call types

| CWScript | Rust |
|----------|------|
| `exec! $.#reset(...)` | `WasmMsg::Execute` to the current contract with the serialized `ExecuteMsg::Reset` |
| `exec! Bank.#send(...)` | `BankMsg::Send { ... }` as `CosmosMsg` |
| `exec! Wasm.#instantiate(...)` | `WasmMsg::Instantiate { ... }` as `CosmosMsg` |
| `exec! Wasm.#execute(...)` | `WasmMsg::Execute { ... }` as `CosmosMsg` |
| `exec! Wasm.#migrate(address, code_id, payload)` | `WasmMsg::Migrate` with a contract address, a `u64` code ID and a `Binary` message |
| `exec! Cw20(addr).#transfer(...)` | `WasmMsg::Execute` with CW20 transfer msg |
| `query! Bank.#balance(...)` | `BankQuery::Balance { ... }` via `QuerierWrapper` |
| `query! Cw20(addr).#token_info()` | `WasmQuery::Smart` with CW20 query msg |

<a name="cosmwasm-special-types"></a>

## CosmWasm runtime types

| CWScript Usage | Rust Type |
|---------------|-----------|
| `Response` (implicit return) | `cosmwasm_std::Response` |
| `SubMsg` | `cosmwasm_std::SubMsg` |
| `Reply` | `cosmwasm_std::Reply` |
| `Event` | `cosmwasm_std::Event` |
| `Attribute` | `cosmwasm_std::Attribute` |
| `DepsMut` / `Deps` | `cosmwasm_std::DepsMut` / `Deps` |
| `Env` | `cosmwasm_std::Env` |
| `MessageInfo` | `cosmwasm_std::MessageInfo` |

<a name="decimal-utilities"></a>

## Decimal functions

| CWScript | Rust |
|----------|------|
| `Dec.one()` | `Decimal::one()` |
| `Dec.zero()` | `Decimal::zero()` |
| `Dec.permille(n)` | `Decimal::permille(n)` |
| `Dec.ratio(a, b)` | `Decimal::from_ratio(a, b)` |

<a name="address-utilities"></a>

## Address functions

| CWScript | Rust |
|----------|------|
| `Addr.validate!(s)` | `deps.api.addr_validate(&s)?` |
| `Addr.unchecked(s)` | `Addr::unchecked(s)` |
| `Addr.canonicalize!(s)` | `deps.api.addr_canonicalize(&s)?` |
| `Addr.humanize!(s)` | `deps.api.addr_humanize(&s)?` |
| `Addr.empty()` | `Addr::unchecked("")` |

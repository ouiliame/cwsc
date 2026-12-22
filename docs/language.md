# CWScript language specification

CWScript compiles smart contracts to Rust for cosmwasm-std 1.5. This document describes the language design. The [status table](../STATUS.md) identifies the implemented subset and its tests. Some fragments use proposed features or omit surrounding definitions. The [Counter](../contracts/examples/counter/src/Counter.cws) is a complete runnable example.
The [contract bindings](contract-bindings.md) describe stored messages, reply decoding and deadlines.

## Source files

CWScript source files have the `.cws` extension. A lone `.cws` file is implicitly its own project. For multi-file projects, a `cwsproject.json` must exist (analogous to `Cargo.toml` or `package.json`).

```json
{
  "name": "my-project",
  "version": "0.0.1",
  "sourceDir": "src",
  "buildDir": "build"
}
```

## Imports

```cws
import { Cw20, MinterData } from "./cw20.cws";
import { Asset as MyAsset } from "./lib.cws";
import { Exchange } from "injective/modules";
import { SubaccountId, MarketId } from "injective/types";
import { FPDecimal } from "injective/math";
import { CW2 } from "cosmwasm/stds";
```

The CLI resolves relative imports from local `.cws` files, including names introduced with `as`. The CLI and browser also recognize [registry packages](../packages/registry/README.md). External module names are syntax examples. The compiler has no package resolver for Injective modules.

## Constants

Top-level constants are declared with `const`:

```cws
const CONTRACT_NAME = "crates.io:atomic-order-example"
const CONTRACT_VERSION = "0.0.1"
const COMMISSION_RATE = 3  // 3 permille
```

## Contracts

A contract combines state and logic, similar to a class in OOP. It is the primary organizational unit in CWScript. Importantly, there is a distinction between a **contract definition** (its code) and a **contract instance** (a deployed instance on-chain with its own address and state).

```cws
contract Counter {
  state { ... }
  #instantiate(...) { ... }
  exec #increment() { ... }
  query #count() -> U32 { ... }
}
```

A contract can extend one parent and implement several interfaces. The compiler [merges the parent declarations and checks the resulting signatures](inheritance.md).

```cws
contract Child extends Parent implements Interface1, Interface2 {
  // ...
}
```

The `export` modifier selects a contract for generation when the file has several candidates.

```cws
export contract TerraswapPair { ... }
```

## Interfaces

Interfaces declare the shape of a contract without providing implementation. They define entrypoint signatures, types, and can include namespaced type definitions.

```cws
interface Cw20 {
  #instantiate(
    name: String,
    symbol: String,
    decimals: U8,
    initial_balances: List[Cw20.Coin],
    mint: struct MinterResponse {
      minter: String,
      cap?: U128
    }
  )

  exec #transfer(recipient: String, amount: Int)
  exec #burn(amount: Int)
  exec #mint(recipient: String, amount: Int)
  exec #send(contract: String, amount: Int, msg: Binary)

  query #balance(address: String) -> struct { balance: Int }
  query #token_info() -> struct {
    name: String,
    symbol: String,
    decimals: U8,
    total_supply: Int,
  }
  query #minter() -> Cw20.MinterResponse?

  // Namespaced struct
  struct Coin {
    address: String,
    amount: U128
  }
}
```

The compiler checks handler signatures, including parameter names, order and types. The [interface fixture](../contracts/examples/lang-features/src/Interfaces.cws) includes the corresponding implementation.

```cws
contract Token implements Cw20 {
  // Every declared message needs an implementation.
}
```

Interfaces support inheritance:

```cws
interface IChild extends IParent1, IParent2 {}
```

## State blocks

State declares the contract's persistent storage. There are two storage types:

```cws
state {
  count: U32;              // Item storage (single value)
  owner: Addr;             // Item storage
  balances[Addr]: U128;    // Map storage (key: Addr, value: U128)
}
```

Inline struct definitions are allowed within state blocks:

```cws
state {
  config: struct ContractConfigState {
    market_id: MarketId,
    owner: Address,
    contract_subaccount_id: SubaccountId,
    base_denom: String,
    quote_denom: String
  }

  cache: struct SwapCacheState {
    sender_address: String,
    deposited_amount: Coin
  }

  pair_info: struct PairInfo {
    asset_infos: [AssetInfo; 2],
    contract_addr: String,
    liquidity_token: String,
    asset_decimals: [U8; 2],
  }
}
```

## State access and defaults

State is accessed via the `$state` context variable:

```cws
$state.count = 10;                    // Write
let x = $state.count;                 // Read
let { config } = $state;              // Destructure
$state.balances[$info.sender] += 100; // Map access
```

A plain item read requires an existing value. The expression `$state.count ?? 0` returns zero when the item is absent. It leaves storage unchanged. The same rule applies to a map entry such as `$state.balances[addr] ?? 0`. A stored zero or `false` remains a value. The fallback runs only on absence or `None`. A decoding error still fails the call.

<a name="entry-points-message-handlers"></a>

## Message handlers

<a name="instantiate"></a>

### Instantiate handlers

Called when a new instance of the contract is created via `wasm/MsgInstantiateContract`. Has access to `$info`, `$env`, and `$state`.

```cws
#instantiate(count: U32?, owner: Addr?) {
  $state.count = count ?? 0;
  $state.owner = owner ?? $info.sender;
}
```

Parameters with doc comments:

```cws
#instantiate(
  /// Asset infos
  asset_info: [AssetInfo; 2],
  /// Token contract code ID for initialization
  token_code_id: U64,
  asset_decimals: [U8; 2]
) {
  // ...
}
```

### Execute handlers

Called against an existing contract instance via `wasm/MsgExecuteContract`. Has access to `$info` (sender, funds), `$env`, and `$state`. May emit events and trigger submessages.

```cws
exec #increment() {
  $state.count += 1;
}

exec #reset(count: U32?) {
  if $info.sender != $state.owner {
    fail! Unauthorized();
  }
  $state.count = count ?? 0;
}

exec #swap_spot(quantity: FPDecimal, price: FPDecimal) {
  let { config } = $state;
  let contract = $env.contract.address;
  let subaccount_id = config.contract_subaccount_id;
  let min_deposit = price * quantity;

  if $info.funds.is_empty() {
    fail! "No funds deposited!";
  }

  let message_deposit = FPDecimal!($info.funds[0].amount);

  if message_deposit < min_deposit {
    fail! "Deposit: {message_deposit} below min_deposit: {min_deposit}";
  }

  // ... construct order and execute
}
```

### Query handlers

A query reads an existing contract without a transaction. It can access `$env` and read `$state`. It has no sender, attached funds or response builder.

```cws
query #count() -> U32 {
  return $state.count;
}

query #pair() {
  return $state.pair_info;
}

query #pool() {
  let { pair_info } = $state;
  let { contract_addr } = pair_info;
  let assets = $.query_pools!(pair_info, contract_addr);
  let { total_supply as total_share } = query! Cw20(contract_addr).#token_info();
  return PoolResponse { assets, total_share };
}
```

<a name="tuple-parameter-syntax"></a>

### Tuple parameters

Execute/query handlers can use tuple-style parameters (destructured from the message):

```cws
exec #receive([msg: Cw20ReceiveMsg]) {
  let contract_addr = $info.sender;
  let inner = deserialize![Cw20HookMsg](msg.msg);
  // ...
}
```

<a name="migrate-handler"></a>

### Migration handlers

When an administrator upgrades a contract, its `migrate` handler can read the previous state and write the new layout. The [meter test](../packages/compiler/tests/meter.test.ts) covers a compatible layout.

```cws
migrate() {
  // migration logic
}
```

### Reply handlers

A reply handler runs after a submessage. The contract can request a callback on success or on error. The following order sketch assumes an external Exchange binding. See [Replies.cws](../contracts/examples/lang-features/src/Replies.cws) for a compilable Wasm example.

**Success replies** have access to `$env`, `$state`, `$data` (Binary response), and `$events`:

```cws
reply.success handle_atomic_order() {
  let dec_scale_factor = FPDecimal(1000000000000000000);
  let order_response = Exchange.#create_spot_market_order.parse_response!($data);
  let trade_data = order_response.results ?? fail! "No trade data in order response";
  let quantity = FPDecimal!(trade_data.quantity);
  let price = FPDecimal!(trade_data.price);
  let fee = FPDecimal!(trade_data.fee);

  let { config, cache } = $state;
  let contract_address = $env.contract.address;
  // ...
  exec! Bank.#send(cache.sender_address, [purchased_coins, leftover_coins]);
}
```

**Error replies** have access to `$env`, `$state`, and `$error`:

```cws
reply.error handle_failed_order() {
  // $error contains the error string
  // handle failure...
}
```

Reply handlers are connected to submessages via annotations or the `.reply_on_success()` method:

```cws
// Method chaining style
exec! Wasm.#instantiate(...).reply_on_success(gas_limit=None, id=REPLY_ID);

// Annotation style
@reply.success(handle_atomic_order)
exec! Exchange.#create_spot_market_order(contract, order);
```

<a name="special-context-variables-"></a>

## Context variables (`$`)

The handler determines which values are in scope. A helper can ask for part of that context in its parameter list.

| Variable | Value | Handler scope |
| --- | --- | --- |
| `$state` | Persistent storage | All handlers. Queries have read access only. |
| `$env` | Contract address, block time and height | All handlers |
| `$info` | The message sender and funds | `#instantiate` and `exec` |
| `$res` | The response being built, including data, events, attributes and messages | `#instantiate`, `exec`, `reply` and `migrate` |
| `$data` | The submessage response data | `reply.success` |
| `$events` | Events emitted by the submessage | `reply.success` |
| `$error` | The failure message | `reply.error` |

The [context example](../contracts/examples/lang-features/src/ContextVars.cws) uses `$info.funds` inside an execute handler. A query can accept an address as a parameter. That parameter carries no proof of who called the query.

<a name="passing-context-to-functions"></a>

### Function context parameters

Functions within a contract can explicitly request context via the `$` parameter. Functions that reside inside a contract will infer that `$` refers to the surrounding contract.

```cws
// The caller supplies the context available in its handler.
fn query_pools!($, pair_info: PairInfo, addr: Address) { ... }

// Read-only state access
fn read_only_fn($state) { ... }

// Mutable state access
fn mutable_fn(mut $state) { ... }

// Calling from within a handler:
$.query_pools!(pair_info, $env.contract.address);
$.assert_deadline!($env.block.time.seconds(), deadline);
```

The `$` or `mut $` parameter passes the context bundle. `$state` gives only state access. `mut $state` gives mutable state access. This is analogous to how `self` works in Rust, but more concise.

## Functions

Regular functions within a contract:

```cws
fn hello() { }                          // Simple function
fn add(a: Int, b: Int) -> Int { ... }   // With return type
fn might_fail!() { ... }                // Fallible (can fail!)
fn generic[%T](x: %T) { ... }          // Generic function
fn fallible_generic![%T](x: %T) { ... } // Both
```

The following helpers take ordinary parameters and need no execution context.

```cws
fn compute_swap!(offer_pool: U128, ask_pool: U128, offer_amount: U128) -> [U128; 3] {
  // Pure computation needs no context.
}

fn assert_max_spread!(
  belief_price: Dec?,
  max_spread: Dec?,
  offer_asset: Asset,
  return_asset: U128,
  spread_amount: U128,
  offer_decimal: U8,
  return_decimal: U8
) {
  // validation logic
}
```

## Type system

### Primitive types

| CWScript | Description |
|----------|-------------|
| `U8`, `U16`, `U32`, `U64` | Unsigned integers |
| `U128`, `U256` | Large unsigned integers |
| `Int` | Signed integer |
| `String` | UTF-8 string |
| `Bool` | Boolean (true/false) |
| `Addr` / `Address` | CosmWasm address |
| `Dec` | Decimal number |
| `Binary` | Raw binary data |
| `Coin` | CosmWasm coin (amount + denom) |
| `None` | Absence of value |

### Composite types

```cws
T?                  // Option type (Some(T) or None)
[T; N]              // Fixed-size array
List[T]             // Dynamic list (Vec)
#{K => V}           // Map type
(T1, T2)            // Tuple type
```

### Struct definitions

Both struct declarations accept a positional constructor call.

```cws
// Named fields (brace syntax)
struct Point { x: Int, y: Int }

// Positional fields (paren syntax)
struct Coin(amount: U128, denom: String)

// Generic struct
struct Pair[%T, %U] { first: %T, second: %U }
```

All structs are callable as constructors (no `new` keyword needed, like Python dataclasses):

```cws
let p = Point { x: 1, y: 2 };              // Brace syntax
let c = Coin(100, "uusd");                  // Positional constructor
let c = Coin(amount=100, denom="uusd");     // Named arguments

// Shorthand field initialization (like JS)
let config = ContractConfigState {
  market_id,                                // same as market_id: market_id
  base_denom: market.base_denom,
  owner: $info.sender,
};
```

### Tuple definitions

```cws
tuple Pair([Int, String]);
tuple Triple[%T]([%T, Int, %T]);
```

<a name="unit-definitions"></a>

### Unit types

```cws
unit Empty;
```

### Enum definitions

Enum variants are prefixed with `#`. This creates a visual parallel with entrypoint handlers (`exec #name`) and cross-contract calls (`Contract.#method`), reinforcing that `#` denotes a "variant" or "member" of a namespace.

```cws
enum AssetInfo {
  #Token(contract_addr: String),
  #NativeToken(denom: String)
}

enum Fruit {
  #Apple { x: String, b: Bool },  // Struct variant
  #Orange(peel: Int),              // Tuple variant
  #Banana                          // Unit variant
}

// Hybrid representations are allowed
enum OrderType {
  #BuyAtomic,
  #SellAtomic,
  #Limit { price: Dec, quantity: Dec }
}
```

Creating enum values uses `EnumType.#Variant` notation:

```cws
let a = AssetInfo.#Token { contract_addr: "..." };
let b = AssetInfo.#Token("...");    // Shorthand positional
let o = OrderType.#BuyAtomic;      // Unit variant
```

### Type aliases

```cws
type Amount = U128;
type Pair[%T] = struct InlinePair { a: %T, b: %T };
```

<a name="type-conversion-with-"></a>

### Fallible type conversions

Types can be used as fallible conversion functions:

```cws
let x = U128!(some_value);     // Convert to U128 (may fail)
let y = FPDecimal!(trade_data.quantity);
let z = String!(msg.asset_infos[0]);
```

<a name="error-and-event-definitions"></a>

## Error declarations

```cws
error Unauthorized()
error InsufficientFunds(required: U128, available: U128)
error MaxSpreadAssertion()
error InvalidZeroAmount()
```

## Event declarations

```cws
event Transfer(from: Addr, to: Addr, amount: U128)
event Swap(sender: String, offer: Asset, return_amount: U128)
event ProvideLiquidity(
  sender: String,
  receiver: String,
  assets: [Asset; 2],
  share: String,
  refund_assets: [Asset; 2]
)
```

## Expressions

### Literals

```cws
42                    // Integer
1_000_000             // Integer with separators
3.14                  // Decimal
"hello {name}"        // Interpolated string (double quotes auto-format)
'raw string'          // Raw string (single quotes, no interpolation)
true / false          // Boolean
None                  // None literal
```

Double-quoted strings interpolate expressions inside `{...}`.

### Operators

```cws
// Arithmetic
a + b    a - b    a * b    a / b    a % b    a ** b

// Comparison
a == b   a != b   a < b    a > b    a <= b   a >= b

// Logical
a and b    a or b    not a

// Assignment
a = b    a += b    a -= b    a *= b    a /= b

// Special
a ?? b              // Null coalescing / try-else
a?                  // Exists check (is not None/Error)
fn_call!(args)      // Fallible function call (can propagate errors)
```

### Type checks

```cws
if asset_info is AssetInfo.#Token { ... }
if value is SomeType { ... }
if inner is Cw20HookMsg.#Swap { ... }
```

### Destructuring

```cws
let { belief_price, max_spread, to, deadline } = inner;
let { pair_info } = $state;
let { contract_addr } = pair_info;
let { config, cache } = $state;
let [return_amount, spread_amount, commission_amount] = compute_swap!(...);
```

### Control flow

```cws
// If-else (expression or statement)
let x = if cond { a } else { b };

// Multi-branch if
let spread_amount = if before_spread_deduction > before_commission_deduction {
  before_commission_deduction - before_commission_deduction
} else {
  U256(0)
};

// For loops
for item in items { ... }
for [x, y] in pairs { ... }
for [i, pool] in pools.enumerate() { ... }
for { name as alias } in structs { ... }
for min_asset in min_assets { ... }

```

### Closures

```cws
items.map(|x| x + 1)
items.filter(|x| x > 0)
items.find(|asset| asset.info == min_asset.info)
items.map!(|x| { return compute!(x); })  // Fallible closure
pair_info.asset_infos.map!(|ai| {
  return Asset(ai, query_pool!(ai, addr));
})
```

### Error handling

CWScript uses `try-catch-else` instead of Rust's monadic Result combinators, because:
- There is a limited number of well-known places where errors occur in contracts
- It is more explicit, acting as syntactic "salt" for better security
- It is widely understood (Python, Java, etc.)

```cws
// Fail (halt execution with error)
fail! Unauthorized();
fail! "error message";
fail! "Deposit: {message_deposit} below min_deposit: {min_deposit}";

// Try-catch-else
try {
  risky_operation!()
} catch ErrorType {
  handle_error()
} else {
  fallback_value
}

// Try-else (short form)
let market = try {
  query! Exchange.#market(market_id)
} else fail! "Market with id: {market_id} not found"

// Null coalescing / short-try operator (??)
divide!(5, 0) ?? divide!(3, 0) ?? 0
let trade_data = order_response.results ?? fail! "No trade data"

// Translates to:
try divide!(5, 0) else try divide!(3, 0) else 0
```

### Results and optional values

A fallible helper can propagate an error to its caller. A chain of `??` expressions can supply a fallback for a failed helper call. For a storage read, `??` handles a missing value or a stored `None`. Decoding errors still propagate. The [meter example](../packages/compiler/tests/fixtures/CW20Meter.cws) covers chained item and map reads.

## Cross-contract calls

<a name="module-contracts"></a>

### Bank and Wasm modules

The compiler targets the Bank and Wasm messages in cosmwasm-std 1.5. Wasm calls use an address for an existing instance and a code ID for a new instance. The Exchange examples describe a chain-specific module that needs its own bindings.

<a name="execute-exec"></a>

### Execute messages (`exec!`)

```cws
exec! Wasm.#instantiate(code_id=id, msg=serialize!(init), label="lp");
exec! Wasm.#execute(addr, serialize!(request));
exec! Cw20(token_addr).#transfer(recipient=addr, amount=100);
exec! Bank.#send(to_address=addr, amount=[Coin(100, "uusd")]);
```

### Migration messages

A contract that administers another instance can send a migration message. It supplies the target address, the new code ID and a binary message. A migration carries no funds.

```cws
exec! Wasm.#migrate(msg=payload, contract_addr=target, new_code_id=code_id);
```

The [meter fixture](../packages/compiler/tests/fixtures/CW20Meter.cws) sends this message. Its test passes the binary encoding of `{}` to a handler with no parameters.

<a name="delegate-execute-delegate_exec"></a>

### Self-calls (`delegate_exec!`)

Both forms below send a message to the current contract. Each queues a separate invocation. The receiving handler sees the contract address in `$info.sender`. A helper function is appropriate when the sender must stay the same.

```cws
delegate_exec! #something_else(1);
exec! $.#something_else(1);
```

<a name="query-query"></a>

### External queries (`query!`)

```cws
let result = query! Bank.#balance(addr, denom);
let info = query! Cw20(addr).#token_info();
let count = query! Wasm.#smart[U32](address, CounterQuery.#Count());
```

<a name="with-reply-handlers"></a>

### Submessage reply annotations

The [factory](../contracts/examples/terraswap/src/TerraswapFactory.cws) requests a named success reply after creating a pair. The compiler assigns the submessage ID. The reply can decode the new instance address with `Wasm.#instantiate.parse_response!($data)`.

```cws
@reply.success(ready)
exec! Wasm.#instantiate(code_id=id, msg=serialize!(init), label="pair");
```

<a name="cw2-version-management"></a>

## CW2 contract versions

```cws
CW2.set_contract_version!(mut $, CONTRACT_NAME, CONTRACT_VERSION);
```

<a name="deserialization"></a>

## Message deserialization

```cws
let inner = deserialize![Cw20HookMsg](msg.msg);
```

<a name="parse-submessage-response"></a>

## Instantiation reply decoding

```cws
let response = Wasm.#instantiate.parse_response!($data);
```

This decoder reads an instantiation reply. Other protocols need their own response decoders.

<a name="emit-events"></a>

## Event emission

```cws
// Named event (uses a defined event type)
emit Transfer(from=$info.sender, to=recipient, amount=amount);
emit ProvideLiquidity($info.sender, receiver, assets[0], assets[1], share);

// Anonymous event (ad-hoc key-value pairs)
emit event(method="instantiate", owner=$info.sender);
```

<a name="log-attributes"></a>

## Response attributes

```cws
log {
  action: "transfer",
  from: $info.sender,
  to: recipient,
  amount
}
```

## Annotations

The compiler recognizes `@reply.success(name)` and `@reply.error(name)` on outgoing messages. Each name refers to a reply handler in the contract.

```cws
@reply.error(recover)
exec! $.#reject();
```

The [meter example](../packages/compiler/tests/fixtures/CW20Meter.cws) uses this form to record a rejected self call. The general annotation mechanism and chain-specific extensions in [Annotations.cws](../contracts/examples/lang-features/src/Annotations.cws) are design sketches.

## Impl blocks

```cws
impl Point[] {
  fn __add__(self, other: Point) -> Point {
    return Point(self.x + other.x, self.y + other.y);
  }
}
```

<a name="address-utilities"></a>

## Address functions

```cws
Addr.validate!(to.to_addr)          // Validate address string
Addr.unchecked(msg.sender)          // Create unchecked address
Addr.canonicalize!($info.sender)    // Canonicalize address
Addr.humanize!(pair_info.liquidity_token)  // Humanize canonical address
Addr.empty()                        // Empty address placeholder
// For a chain-specific subaccount ID, accept a String parameter.
```

<a name="decimal-utilities"></a>

## Decimal functions

```cws
Dec.one()                    // 1.0
Dec.zero()                   // 0.0
Dec.permille(COMMISSION_RATE)  // Rate in permille (parts per thousand)
Dec.ratio(a, b)              // a / b as decimal
Dec.ratio!(a, b)             // Fallible decimal ratio
```

## Identifier prefixes

CWScript uses prefix characters to visually distinguish identifier categories:

| Prefix | Meaning | Examples |
|--------|---------|---------|
| (none) | Regular identifiers | `count`, `owner`, `Asset` |
| `#` | Enum variants, handler names | `#Token`, `#increment`, `#swap` |
| `$` | Special context variables | `$state`, `$info`, `$env` |
| `%` | Type parameters (generics) | `%T`, `%U`, `%Key` |

<a name="design-principles"></a>

## Language design

[The design notes](design.md) explain why a handler declares its message and implementation together, how context flows into a helper and which decisions the generator leaves to Rust.

<a name="examples"></a>

## Example contracts

<a name="counter-contract-simple"></a>

### Counter contract

```cws
contract Counter {
  state {
    count: U32,
    owner: Addr
  }

  error Unauthorized()
  error CountIsZeroError()

  #instantiate(count: U32?, owner: Addr?) {
    $state.count = count ?? 0;
    $state.owner = owner ?? $info.sender;
  }

  exec #increment() {
    $state.count += 1;
  }

  exec #decrement() {
    if $state.count == 0 {
      fail! CountIsZeroError();
    }
    $state.count -= 1;
  }

  exec #reset(count: U32?) {
    if $info.sender != $state.owner {
      fail! Unauthorized();
    }
    $state.count = count ?? 0;
  }

  query #count() -> U32 {
    return $state.count;
  }

  query #owner() -> Addr {
    return $state.owner;
  }
}
```

<a name="atomicorderexample-design-sketch"></a>

### AtomicOrderExample contract sketch

This sketch depends on external Injective bindings. The compiler cannot generate a working contract from it.

```cws
import { Exchange } from "injective/modules"
import { SubaccountId, MarketId } from "injective/types"
import { FPDecimal } from "injective/math"
import { CW2 } from "cosmwasm/stds"

const CONTRACT_NAME = "crates.io:atomic-order-example"
const CONTRACT_VERSION = "0.0.1"

contract AtomicOrderExample extends CW2 {

  state {
    config: struct ContractConfigState {
      market_id: MarketId,
      owner: Address,
      contract_subaccount_id: SubaccountId,
      base_denom: String,
      quote_denom: String
    }

    cache: struct SwapCacheState {
      sender_address: String,
      deposited_amount: Coin
    }
  }

  #instantiate(market_id: MarketId) {
    let market = try {
      query! Exchange.#market(market_id)
    } else fail! "Market with id: {market_id} not found"

    let config = ContractConfigState {
      market_id,
      base_denom: market.base_denom,
      quote_denom: market.quote_denom,
      owner: $info.sender,
      contract_subaccount_id: SubaccountId.default($env.contract.address, 0),
    }

    CW2.set_contract_version!(mut $, CONTRACT_NAME, CONTRACT_VERSION)
    $state.config = config
    emit event(method="instantiate", owner=$info.sender)
  }

  reply.success handle_atomic_order() {
    let dec_scale_factor = FPDecimal(1000000000000000000)
    let order_response = Exchange.#create_spot_market_order.parse_response!($data)
    let trade_data = order_response.results ?? fail! "No trade data in order response"
    let quantity = FPDecimal!(trade_data.quantity)
    let price = FPDecimal!(trade_data.price)
    let fee = FPDecimal!(trade_data.fee)

    let { config, cache } = $state
    let contract_address = $env.contract.address
    let subaccount_id = config.contract_subaccount_id
    let purchased_coins = coin(quantity, config.base_denom)
    let paid = quantity * price + fee
    let leftover = cache.deposited_amount.amount - paid
    let leftover_coins = Coin(leftover, config.quote_denom)

    exec! Exchange.#withdraw(contract_address, subaccount_id, purchased_coins)
    exec! Exchange.#withdraw(contract_address, subaccount_id, leftover_coins)
    exec! Bank.#send(cache.sender_address, [purchased_coins, leftover_coins])
  }

  exec #swap_spot(quantity: FPDecimal, price: FPDecimal) {
    let { config } = $state
    let contract = $env.contract.address
    let subaccount_id = config.contract_subaccount_id
    let min_deposit = price * quantity

    if $info.funds.is_empty() {
      fail! "No funds deposited!"
    }

    let message_deposit = FPDecimal!($info.funds[0].amount)

    if message_deposit < min_deposit {
      fail! "Deposit: {message_deposit} below min_deposit: {min_deposit}"
    }

    let order = SpotOrder(
      price, quantity, OrderType.#BuyAtomic, config.market_id, subaccount_id, contract
    )

    let coins = $info.funds[0]
    $state.cache = SwapCacheState($info.sender, coins)

    exec! Exchange.#deposit(contract, subaccount_id, coins)

    @reply.success(handle_atomic_order)
    exec! Exchange.#create_spot_market_order(contract, order)
  }
}
```

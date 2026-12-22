# CWScript language design

A reader of [Counter](../contracts/examples/counter/src/Counter.cws) can find the rule for resetting the count in one place.

```cws
exec #reset(count: U32?) {
  if $info.sender != $state.owner {
    fail! Unauthorized();
  }

  $state.count = count ?? 0;
}
```

The first line declares a message a caller can send. The body says who may send it and what happens if the caller leaves out the count. The compiler turns that declaration into a Rust message variant, a dispatch arm and a handler.

CWScript was designed for sketching CosmWasm contracts. Its priorities, in order, are safety, fidelity to the CosmWasm execution model, clarity and the cost of the generated code. The design aims to make the rules of a contract easy to review before working through the generated Rust. The [status table](../STATUS.md) describes the tested subset for cosmwasm-std 1.5.

<a name="a-contract-and-its-instances"></a>

## Contract instances and entry points

Uploading compiled WebAssembly gives the code an ID. Instantiating that code creates a contract with its own address and storage. Two instances of Counter can have different owners and counts.

CosmWasm calls an entry point on an instance. The kind of call determines what the handler can do.

| Entry point | Operation | CWScript declaration |
| --- | --- | --- |
| Instantiate | Create an instance and initialize its state | `#instantiate(...)` |
| Execute | Request a change to the instance | `exec #reset(...)` |
| Query | Read a result without changing storage | `query #count()` |
| Reply | Handle a submessage result | `reply.success ready()` or `reply.error recover()` |
| Migrate | Run new code against the instance's existing state | `migrate(...)` |

A contract definition groups these handlers with its persistent fields, local types, errors and events. An [interface](inheritance.md) can describe the messages another contract expects without providing a body for each handler.

<a name="the-context-prefix"></a>

## Context variables

Consider the two Rust signatures below. The execute handler receives mutable dependencies and a message from a sender. The query receives read-only dependencies and has no sender.

```rust
pub fn execute(deps: DepsMut, env: Env, info: MessageInfo, msg: ExecuteMsg)
    -> Result<Response, ContractError> { /* ... */ }

pub fn query(deps: Deps, env: Env, msg: QueryMsg)
    -> Result<Binary, ContractError> { /* ... */ }
```

CWScript reserves the `$` prefix for values the execution environment provides. In the reset example, `count` comes from the caller, `$info.sender` comes from the transaction and `$state.owner` comes from contract storage. A caller cannot choose the value of `$info.sender` by adding a field to the message.

A helper declares the access it needs. The [context example](../contracts/examples/lang-features/src/ContextVars.cws) includes these two functions.

```cws
fn current($state) -> U32 {
  return $state.count;
}

fn mutable_fn(mut $state) {
  $state.count = 1;
}
```

A helper that takes `$` can use the surrounding handler's context. A call such as `$.bump!(1)` stays inside that handler. The [language reference](language.md#context-variables-) lists the values available in each handler.

<a name="messages-and-variants"></a>

## Message and enum variants

In Rust the caller selects a variant of `ExecuteMsg`. CWScript marks that choice with `#`. The same notation selects one of the alternatives in a user-defined enum.

```cws
enum EnAssetInfo {
  #Token(contract_addr: String),
  #NativeToken(denom: String)
}

let asset = EnAssetInfo.#NativeToken(denom="uusd");
```

A field access such as `asset.denom` would require the value to have that field. The variant tells a reader which shape to expect. See the [enum examples](../contracts/examples/lang-features/src/Enums.cws) for variant checks and positional construction.

## Struct constructors

Records use the same constructor syntax. A short call can follow declaration order. Named arguments help distinguish adjacent fields of the same type.

```cws
struct SPoint { x: Int, y: Int }

let origin = SPoint(0, 0);
let corner = SPoint(x=20, y=10);
```

The [struct examples](../contracts/examples/lang-features/src/Structs.cws) also show brace initialization and shorthand fields.

<a name="calling-a-helper-and-sending-a-message"></a>

## Helper calls and queued messages

A helper can return a value immediately. An `exec!` statement queues a message in the response. The receiving contract runs when the host processes that message.

This distinction matters even when both handlers belong to the same instance. In the [meter](../packages/compiler/tests/fixtures/CW20Meter.cws), the following statement requests another call to the same contract.

```cws
exec! $.#set(old=4, value=0);
```

The receiving handler sees the contract's address as the sender. It can reject a direct call from an outside account. The shorter `delegate_exec! #set(5)` also queues a self call and leaves the optional argument empty.

## Reply handlers

A reply annotation connects a queued message to the code that will handle its result. Here a failed child call gives the parent a chance to record the failure.

```cws
exec #attempt() {
  @reply.error(recover)
  exec! $.#reject();
}
reply.error recover() { $state.caught = true; }
```

The compiler assigns the reply ID and emits the dispatch code. Other annotation ideas, including chain-specific extensions in [Annotations.cws](../contracts/examples/lang-features/src/Annotations.cws), remain design sketches.

<a name="missing-values-and-errors"></a>

## Missing storage values

Counter gives a missing parameter a default with `count ?? 0`. A storage expression can use the same notation. The meter starts with no stored count, so its first query returns 7.

```cws
query #count() -> U128 { return $state.count ?? 7; }
```

This query leaves storage empty. Once a caller saves zero, the query returns zero. A plain read of a missing item fails. If the stored bytes cannot be decoded, even the query with a default returns an error. Treating corrupted data as an empty slot would hide a storage problem during an upgrade.

## Fallible functions

A function name ending in `!` marks a call that can fail. The [error handling example](../contracts/examples/lang-features/src/ErrorHandling.cws) uses `try` and `catch` to handle specific failures. A chain such as `$.divide!(5, 0) ?? $.divide!(3, 0) ?? 0` tries the next alternative on failure.

A handler can stop with a declared error such as `fail! Unauthorized()` or provide a message. Double-quoted strings interpolate expressions, as in `fail! "Market with id: {market_id} not found"`. Single-quoted strings preserve literal braces. The generated Rust uses a contract error enum and Rust's `Result` to propagate failures.

<a name="reading-the-generated-rust"></a>

## Generated Rust for storage updates

The [Counter output](../packages/compiler/tests/golden/lib.rs.snap) shows the storage and control flow behind a single line of CWScript.

```cws
$state.count += 1;
```

```rust
COUNT.update(ctx.deps.storage, |mut c| -> StdResult<_> {
    c += 1;
    Ok(c)
})?;
```

The generator uses `cw-storage-plus` items and maps. It builds the Rust types for messages and supplies the serialization and schema derives. Cargo checks the generated program for Rust type and ownership errors.

## Contract behavior tests

A successful build alone cannot establish how a contract behaves. The [native behavior tests](../packages/compiler/tests/behavior/tests/contracts.rs) send JSON messages through the generated entry points. The [meter test](../packages/compiler/tests/meter.test.ts) compares an interpreted program with the same program running as Rust, including a direct migration and a migration sent by another contract.

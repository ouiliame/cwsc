# Contract bindings for CosmWasm 1.5

The [governance contract](../packages/compiler/tests/fixtures/Governance.cws) and its [transaction comparison](../packages/compiler/tests/governance.test.ts) exercise the same operations in Rust and the interpreter. The handler examples omit authorization so the tests can exercise each operation directly. A proposal contract needs to authorize the caller before it sends any stored messages.

<a name="messages"></a>

<a name="syntax-choices"></a>

## Stored messages

A proposal can hold a `List[CosmosMsg]`. Each element keeps its normal JSON envelope. The `msg` field of a Wasm execution still holds a base64-encoded `Binary`. The ordinary `exec!` grammar accepts a message value.

```cws
struct Proposal { msgs: List[CosmosMsg] }
state { proposal: Proposal }
exec #run() {
  for message in $state.proposal.msgs { exec! message; }
}
```

The sending contract sets the reply policy when it sends a message. Messages run in order with the contract as sender. An uncaught failure undoes earlier transfers and storage writes in the transaction. A `WasmMsg` value goes directly to the Wasm module. The interpreter accepts Bank send and burn, plus Wasm execute, instantiate and migrate. The generated Rust uses the standard 1.5 message enum.

## Wasm instantiation messages

An ordinary `Wasm.#instantiate` accepts an optional `String?` administrator, the code ID, a binary message, optional funds and a label. The compiler rejects unknown or duplicate fields. A salt belongs to `Wasm.#instantiate2`.

## Reply IDs and response data

Inside a reply, `$id` reads the numeric ID. The default IDs start at 1 in declaration order. A call with `.reply_on_error(id=i)` uses that ID. A missing route fails the transaction. In a success handler, `Wasm.#execute.parse_response!($data)` decodes the execute response envelope. Its `data` is optional binary. The callee decides how to encode the inner bytes.

<a name="storage-and-queries"></a>

## Storage updates

`$state.ballots[addr].weight += 1` evaluates the key once and writes the changed record back. A missing record fails. A stored list supports `$state.hooks.push(addr)` after initialization. Both operations require writable state.

## Smart query fallbacks

A required `query! Wasm.#smart[Active](addr, request)` propagates a failed query. With `?? Active(true)`, the caller requests a fallback on a failed query. An actual response containing `false` remains false.

## CW2 contract versions

`CW2.set_contract_version!(mut $, name, version)` reserves the item key `contract_info`. A query can return `CW2.get_contract_version!()` as `ContractVersion`, a record with `contract` and `version` strings.

## Payment checks and bank queries

`must_pay!($info, denom)` returns the single positive payment as `U128`. `nonpayable!($info)` rejects attached funds. `query! Bank.#supply(denom)` returns a Coin and selects the `cosmwasm_1_1` capability. `query! Bank.#all_balances(addr)` returns a list of coins.

<a name="time-and-arithmetic"></a>

## Block deadlines

A `Duration` carries a height or a number of seconds. `duration.after($env.block)` produces an `Expiration`. The variants are `#AtHeight`, `#AtTime` and `#Never()`. The predicate `expiry.is_expired($env.block)` includes the first block at the deadline. `Timestamp` uses a decimal string of nanoseconds on the wire. Its `plus_seconds` method preserves subsecond precision.

## Decimal percentages and enum fields

`Dec.percent(60)` represents 0.6 exactly. The declaration `enum Rule { #Percent([Dec]), #Majority {} }` puts the decimal directly under the JSON tag, as in `{"percent":"0.6"}`. Inside `if rule is Rule.#Percent`, the expression `rule[0]` selects the positional payload. A literal index and a matching guard keep the read local to its variant.

## Checked integer arithmetic

`U256(n)` widens a `U128`. The product `n.full_mul(2)` keeps the full 256 bits. The fallible methods `checked_add!`, `checked_sub!`, `checked_mul!` and `checked_div!` propagate errors through the handler.

<a name="historical-votes-and-pages"></a>

## Storage snapshots

A snapshot records the value before the first write in a block. If an address had 7 votes at the start of block 40 and two transfers leave it with 9 votes, a query at 40 still returns 7. A query at 41 returns 9 until another change. A missing historical value is `None`.

```cws
state {
  power: SnapshotMap[Addr, U64]
  total: SnapshotItem[U64]
  voters[(U64, Addr)]: U64
}
query #history(addr: Addr, h: U64) -> U64? {
  return $state.power[addr].at_height(h);
}
query #page(id: U64, after: Addr?, limit: U32) {
  return $state.voters.prefix(id).range(after, limit);
}
```

The existing parameterized type syntax distinguishes snapshots from ordinary items and maps. Each snapshot uses `cw-storage-plus` with `Strategy::EveryBlock`. The primary key supplies the stems for `__checkpoints` and `__changelog`. State writes and deletions include the block height.

## Map pagination

The methods `range`, `keys` and `values` return lists. All accept an exclusive start key, a limit and a descending flag. Omitted arguments select the beginning of the order, no limit and ascending order. A prefix fixes the first component of a pair. The remaining key determines the cursor. Public endpoints should impose their own page size.

## Deterministic contract addresses

`Wasm.#instantiate2` requires a binary salt and selects the `cosmwasm_1_2` feature. Repeated creation at the same address fails. The interpreter uses the default cw-multi-test 0.20 mock address format. A chain computes its own address.

<a name="custom-hosts"></a>

## Custom chain bindings

A binding package declares the request types as ordinary records or enums. A contract uses one custom message type and one custom query type. The type arguments let the compiler specialize the Rust response and dependencies.

```cws
exec! Chain.#send[NeutronMsg](NeutronMsg.#CreateDenom(subdenom));
return query! Chain.#query[NeutronQuery, FullDenomResponse](request);
```

The [Neutron package](../packages/compiler/bindings/neutron) covers token factory requests, interchain query registration and a key-value result callback. The [Osmosis package](../packages/compiler/bindings/osmosis) encodes a pool manager swap and sends it via `exec! Stargate.#send(type_url, value)`. This operation selects the 1.5 Stargate feature. The packages are local source examples outside the published registry.

[Sei](../packages/compiler/bindings/sei) illustrates oracle rates and time-weighted averages. [Terra Classic](../packages/compiler/bindings/terra-classic) uses historical treasury queries. [Babylon](../packages/compiler/bindings/babylon) records a digest with the Bitcoin height and epoch. The [host comparisons](../packages/compiler/tests/bindings.test.ts) run fixed request and response pairs locally.

## Interpreter host functions

The interpreter accepts a second argument to `new Chain` with pure host functions. `customQuery(request)` returns a response object. `customMessage(sender, message)` and `stargate(sender, typeUrl, base64)` return a Boolean indicating acceptance. A missing route fails. A mock cannot establish that a particular validator exposes a route. The [wire tests](../packages/compiler/tests/bindings.test.ts) compare requests to generated Rust.

<a name="versioned-storage-and-replies"></a>

## Storage keys and migration

Use `@key("proposal_result") last_id: U64` to keep a storage key when you rename a field. A second declaration `@legacy("proposal_result") previous_id: U64` gives the migration a read-only view of the old representation. A contract can have just one writable field per namespace. Read the old value before overwriting it. Check the previous contract name and version with CW2 and update the metadata only after the conversion succeeds.

A record migration keeps its named fields. Brackets in `migrate([mode: Upgrade])` make the single parameter the entire message. For an enum variant `#Compatible {}`, send `{"compatible":{}}`.

## Reply arguments and ID encoding

For a message that carries an application ID, attach `@reply.error(recover, proposal)` to the execution and declare `reply.error recover(proposal: U64)`. The high 32 bits store the handler's one-based declaration number. The low 32 bits store the argument. Sending an argument greater than 4294967295 fails. The handler receives the decoded argument and can inspect the full ID with `$id`. This layout also works with success replies. Changing the declaration order changes the numeric tags.

## Reusable contracts

These source files use the normal contract grammar. Pass a file to `cwsc build` or include it as a base contract. They are independent of the published library catalog.

- [Voting](../contracts/lib/voting.cws) handles a strict majority, an inclusive percentage, a count or a threshold with quorum. A tie fails a strict majority. Abstentions count toward quorum. The deciding vote excludes them from its denominator. The percentage calculation uses the [DAO DAO precision factor](https://github.com/DA0-DA0/dao-contracts/blob/cb12be0e04c1014b7377391225071c6fcaf82bf8/packages/dao-voting/src/voting.rs) of one billion. The caller selects the eligible votes and enforces any minimum voting period. An early result can have both flags false.
- [Ownable](../contracts/lib/ownable.cws) uses the [cw-ownable 0.5.1 actions](https://docs.rs/cw-ownable/0.5.1/cw_ownable/enum.Action.html). A single bracketed parameter in `exec #update_ownership([action: Action])` places the value directly under the message tag. For example, send `{"update_ownership":"accept_ownership"}`. The same rule applies to a single bracketed query parameter. Acceptance at the expiration height fails.
- [Hooks](../contracts/lib/hooks.cws) stores validated addresses in registration order. The admin can remove a hook by address or zero-based index. The example aborts notification on the first failure. A caller with a different policy can use the list and attach a reply handler to each message.
- [Claims](../contracts/lib/claims.cws) limits each account to 100 outstanding deposits of the example token `utest`. Claiming pays the mature entries together and keeps the rest.
- [Deposits](../contracts/lib/deposits.cws) checks a native name with `Bank.valid_denom(name)` or validates a CW20 address and queries its token information. A native name has 3 to 128 ASCII characters, begins with a letter and then allows letters, digits and `/:._-`. The bank checks actual balances. For CW20, grant an allowance to the deposit contract before collecting.

## List updates

A local list or stored list item supports `.push(value)`, `.insert(index, value)` and `.remove_at(index)`. Insertion at the end is valid. Removal requires an existing index. For a list held under a map key, bind a local list and assign it back to the key after changing it. Mutating a temporary would discard the result, so the compiler rejects that form.

<a name="ordered-and-historical-data"></a>

## Secondary storage indexes

The [owner index](../contracts/lib/indexed.cws) maintains a second map keyed by owner and ID. A failed replacement restores both maps. Keep the writes together in the same handler. The projection is explicit and must be maintained by any new write path.

## Historical balances and delegations

[Delegations](../contracts/lib/delegations.cws) stores a snapshot of the active list and a separate counter per account. IDs start at zero and survive removal. Historical reads exclude entries whose expiration is at or before the requested height. [Wormhole](../contracts/lib/wormhole.cws) reads the last balance at or before a height. An earlier change must also adjust every later scheduled balance. A subtraction that would make any balance negative fails the transaction.

These examples use the existing storage grammar. They model [snapshot vectors](https://github.com/DA0-DA0/dao-contracts/tree/cb12be0e04c1014b7377391225071c6fcaf82bf8/packages/cw-snapshot-vector-map) and [scheduled changes](https://github.com/DA0-DA0/dao-contracts/tree/cb12be0e04c1014b7377391225071c6fcaf82bf8/packages/cw-wormhole) with local storage layouts. Both scan one account's entries. Bound the number per account before using these patterns for large collections.

<a name="conversion-and-comparison"></a>

## Duration comparisons

`duration.shorter!(other)` requires two heights or two times. `expiry.extend!(duration)` adds matching units and preserves `Never`. Mixed units and arithmetic overflow return errors.

## Numeric conversions and decimal ratios

`U128!(wide)` rejects a value outside the target width. `Dec.permille(4)` gives 0.004 and `Dec.ratio!(U128(1), U128(3))` rounds down to 18 decimal places. Zero denominators fail.

## Tuple parameters in messages

An execute or query handler with two or more bracketed parameters accepts an array in declaration order. For `query #combine([left: U64, right: U64])` the message is `{"combine":[3,4]}`. The interpreter checks the array length.

## Wasm message variant checks

A factory can require an execute message with `if message is not WasmMsg.#Execute { fail! "Expected Execute"; }` before forwarding the value.

## Host callbacks

A host module can deliver a privileged callback with no sender or funds. The declaration takes one bracketed parameter. Its type describes the entire message. In the Neutron example the host sends `{"kv_query_result":{"query_id":23}}`.

```cws
enum NeutronCallback { #KvQueryResult(query_id: U64) }
state { last_query: U64 }
sudo([callback: NeutronCallback]) {
  if callback is NeutronCallback.#KvQueryResult {
    let { query_id } = callback;
    $state.last_query = query_id;
  }
}
```

The compiler generates a separate `sudo` export. Only `chain.sudo(address, message)` invokes it in the interpreter. Sending the same JSON through `execute` fails. A contract can also declare a migration. Both entry points have mutable storage and reject `$info`.

## Protobuf fields

Use the field numbers from the module's schema. `Proto.uint64(1, id)` writes a varint field. `Proto.text(2, name)` and `Proto.bytes(3, payload)` write length-delimited fields. Each call returns `Binary`. `Proto.join(fields)` concatenates a list in order, so repeated fields can share a number. A field number must be a positive decimal literal below 536870912 and outside the reserved interval 19000 through 19999.

A reader requests a particular scalar field. `Proto.read_text!(1, data)` returns a string and `Proto.read_uint64!(1, data)` returns a `U64`. Missing fields, malformed lengths and mismatched wire types fail. These helpers cover the fields used by the example, including embedded route messages. They do not validate a complete protobuf schema.

## Numeric and binary values

`U64` uses a JSON number. `Uint64` preserves the decimal string used by some module responses. Use `Uint64(height)` when a response needs this representation. `SignedDecimal256!(text)` checks a signed decimal against the 256-bit range with 18 fractional places. Arithmetic such as `price.checked_mul!(factor)` fails on overflow.

`Hex.decode!(text)` accepts pairs of hexadecimal digits and returns `Binary`. `Hex.encode(data)` emits lowercase digits. `sha256(data)` takes binary bytes and returns the binary digest. The Babylon example uses `Hex.encode(sha256(Hex.decode!(data)))` for a storage key.

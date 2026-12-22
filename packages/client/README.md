# TypeScript contract clients

2026-12-22 · `cwsc client` · cosmwasm-std 1.5

A client turns a method call such as `counter.execute.reset({ count: 7 })` into the JSON message `{"reset":{"count":7}}`. The application supplies a transport that knows how to reach the contract and sign transactions.

```sh
cwsc client contracts/examples/counter -o generated
```

This writes `generated/counter/client.ts` and `generated/counter/schema.json`. A project with several contracts gets a directory per generated crate. Without `-o`, the parent directory is `client` under the project's build directory.

## Local example

This example uses the [CWScript interpreter](../engine/README.md) in the repository. The client itself has no runtime dependencies.

```ts
import { Chain } from './packages/engine';
import { createClient, type InstantiateMsg } from './generated/counter/client';

const chain = new Chain();
const src = await Bun.file('contracts/examples/counter/src/Counter.cws').text();
const code = chain.storeCode(src);
const init: InstantiateMsg = { count: 7 };
const instance = chain.instantiate('alice', code, init);
if (!instance.ok) throw Error(instance.error);

const counter = createClient({
  async execute(address, message, funds) {
    const tx = chain.execute('alice', address, message, [...funds]);
    if (!tx.ok) throw Error(tx.error);
    return tx.id;
  },
  async query(address, message) {
    const result = chain.query(address, message);
    if (!result.ok) throw Error(result.error);
    return result.data;
  },
}, instance.address);

await counter.execute.increment();
const count: number = await counter.query.count(); // 8
```

## Message shapes

The client preserves the JSON tag and field names. A single bracketed argument goes directly under its tag. Several bracketed arguments form an array. Optional fields accept omission or `null`. A query without a declared result returns `Promise<unknown>`.

The draft-07 JSON Schema groups the public inputs under `anyOf`. A validator for an execute endpoint can select `#/definitions/ExecuteMsg`. The count response uses `#/definitions/Response_count`. A migration or host callback has its own message definition. The client methods cover ordinary execute and query calls.

| CWScript | TypeScript | JSON example |
| --- | --- | --- |
| `U32`, `U64`, `Int` | `number` | `7` |
| `U128`, `U256`, `Uint64` | `string` | `"9007199254740993"` |
| `Dec` | `string` | `"0.25"` |
| `Binary` | `string` | `"e30="` |
| `Coin` | Object | `{"denom":"utest","amount":"7"}` |

JavaScript numbers lose precision beyond the safe integer range. The schema describes message structure. Range checks for wide values, base64 decoding and address validation still belong to the receiving code. The transport must return decoded JSON and reject failed calls. A TypeScript assertion cannot validate a response at runtime.

The generator refuses incomplete Rust translations and unsupported public types. Bank and Wasm envelopes cover the standard 1.5 messages used by the governance examples. The extended Stargate variant set for stored `CosmosMsg` values needs a separate schema.

## Version boundary

CWScript targets the older `cosmwasm-std` 1.5 API. The [official 2.0 migration guide](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describes the new payload field on submessages and replies. Tests that validate or canonicalize addresses also need valid Bech32 addresses in 2.0.

The [client tests](tests/client.test.ts) type-check a consumer and exercise its generated methods. The [registry tests](tests/registry.test.ts) validate the messages and expected results from the bundled example sequences against each generated schema.

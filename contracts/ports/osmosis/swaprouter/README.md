# Osmosis swap router

A swap router lets a caller trade one token for another through several pools in a single transaction. Each pool holds tokens that can be exchanged. The router sends the whole route to the Osmosis pool manager and pays the caller the amount that the pool manager reports back.

This is an independent CWScript port of [swaprouter at `6972bfd`](https://github.com/osmosis-labs/osmosis/tree/6972bfd827607b0bb3a54b8295a7e5edf0592a72/cosmwasm/contracts/swaprouter). The upstream manifest credits Sunny Aggarwal. Copyright 2021 Osmosis Foundation Ltd. The [Apache 2.0 license](LICENSE) applies here. The port is unaudited and has no endorsement from Osmosis.

## Swap messages

The [CWFiddle session](fiddle.mjs) starts with Alice as the owner. She has saved a route for Bob to use. A denomination is the name the chain gives a token. The mock pools exchange `uosmo` for `uion` in pool 2 and then `uion` for `uatom` in pool 3.

Bob attaches 40 `uosmo` and sends this message. With `route` set to `null`, the router looks up the route Alice saved.

```json
{
  "swap": {
    "input_coin": { "denom": "uosmo", "amount": "40" },
    "output_denom": "uatom",
    "slippage": { "min_output_amount": "20" },
    "route": null
  }
}
```

The mock returns 20 `uatom`. Raising the minimum to 21 rejects the transaction. Reset the session before repeating a successful trade because Bob starts with 50 `uosmo`. Attach only the stated input. As in the original, the contract keeps any excess.

[MockPools](example/MockPools.cws) is a local contract that supplies fixed prices and a swap reply. The session routes the protobuf requests to this contract and starts the router with 80 `uatom` for payouts. It models the example above only. The release build uses the chain's Stargate interface, which sends a message type and its encoded bytes to a chain module.

## Route storage and price limits

| Message | Behavior |
| --- | --- |
| Instantiate with `{"owner":"alice"}` | Validate and store the owner address. |
| `transfer_ownership` | Only the owner can set `new_owner`. |
| `set_route` | Only the owner can save a `pool_route` for an input and output denomination. The router checks both tokens in each pool. |
| `get_owner` and `get_route` | Return the owner or the route for a denomination pair. |
| `swap` | Accept a caller-supplied list of pools or use the saved route. Each hop has a string `pool_id` and a `token_out_denom`. |

The alternative limit `{"twap":{"window_seconds":1,"slippage_percentage":"5"}}` uses a time-weighted average price, the average over the specified interval. Leaving out the interval selects one hour. The router multiplies the prices along the route and allows the stated percentage reduction. With a combined price of 0.5 and an input of 1,000, the minimum is 475.

## CosmWasm version and port differences

[SwapRouter.cws](src/SwapRouter.cws) targets **cosmwasm-std 1.5**. Upstream pins 1.4.4. The [2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe the move from Stargate messages to `Any` and the new payload field on submessages and replies. This port saves the caller and final denomination until the reply arrives.

- The [Rust adapter](osmosis-router/src/lib.rs) wraps the typed liquidity and price queries in `QueryRequest::Stargate`. Build the adapter for the router release. The generated crate alone sends those requests as custom queries.
- The port uses its own contract version and storage layout. Create a fresh instance. It rejects empty swap routes and unknown reply IDs. Error text can differ. The public message tests use the canonical `pool_id` spelling.
- [PoolOrder](example/PoolOrder.cws) is a separate example. It uses the [Osmosis package](../../../../packages/compiler/bindings/osmosis) to swap funds held by the contract. Only the operator can collect the balance above a specified reserve.

## Run the comparison tests

From the repository root, use the workspace dependencies and [release prerequisites](../../../../docs/release.md) with cosmwasm-check 2.2.12. The script also uses Bash, curl and sha256sum.

```sh
bash contracts/ports/osmosis/swaprouter/verify.sh
```

The script verifies the pinned source hashes and runs the two upstream unit tests on 1.4.4 and on the port. For the nine route cases and six swap cases, it links both implementations to 1.5 in cw-multi-test. The upstream test declarations use a local [pool mock](tests/pools.rs) in place of the Go test application and its prebuilt Wasm. The mock transfers balances at fixed rates before checking the minimum. A rejection must restore both pools and the trader's balances.

The script also runs the CWFiddle session and checks both release files against the offline `osmosis-1` profile. These checks do not establish permission to upload or execution on a network.

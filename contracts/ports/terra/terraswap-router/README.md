# TerraSwap router for Terra

The [router](src/TerraswapRouter.cws) exchanges one asset for another when the trade needs more than one pool. For example, one pool can exchange a native coin for a token and a second pool can exchange that token for a different coin. The caller sets a minimum for the whole trade. If the recipient gets less, the transaction reverses both swaps.

This independent CWScript port targets **cosmwasm-std 1.5**. It uses the [TerraSwap router messages](https://github.com/terraswap/terraswap/blob/0765e9144ebf20da97387a20c9f87d754dc17a34/packages/terraswap/src/router.rs) from version 0.2.0. The [CosmWasm 2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) explain how to compare an `Addr` with a validated address in place of a string literal. Version 2.0 also lets a submessage pass a payload to its reply handler.

## CWFiddle swap simulation

The local [CWFiddle sessions](tests/fiddle.mjs) use a mock factory and a mock pool that charges one unit per swap. The separate [ticket example](../ticket-denom) uses a mock of Terra’s token factory. Both run locally without a wallet.

1. Open the generated `build/fiddle.html` from the [verification step](#local-verification). Select **TerraSwap router** and run `query/simulate_swap_operations`. The quote for 12 uaaa is 10 uatom.
2. Select `exec/execute_swap_operations` and run it. In the trace, the first swap leaves 11 ubbb at the router. The second sends 10 uatom to Bob.
3. Change `minimum_receive` to `"11"` and run the message again. The check compares Bob’s balance before and after this transaction. The mock bank shows his 110 uatom unchanged after the rejected trade.

## Router messages

Instantiate with the factory address, for example `{"terraswap_factory":"contract0"}`. A factory looks up the pool for each pair of assets. This query uses the same two steps as the simulation.

```json
{
  "simulate_swap_operations": {
    "offer_amount": "12",
    "operations": [
      {"terra_swap": {
        "offer_asset_info": {"native_token":{"denom":"uaaa"}},
        "ask_asset_info": {"native_token":{"denom":"ubbb"}}
      }},
      {"terra_swap": {
        "offer_asset_info": {"native_token":{"denom":"ubbb"}},
        "ask_asset_info": {"native_token":{"denom":"uatom"}}
      }}
    ]
  }
}
```

| Message | Behavior |
| --- | --- |
| `config` | Returns the factory address. |
| `simulate_swap_operations` | Passes each quoted output to the next pool as its input. |
| `reverse_simulate_swap_operations` | Starts with `ask_amount` and visits the pools in reverse order. |
| `execute_swap_operations` | Accepts native funds. The optional `to` defaults to the sender. The router forwards the optional Unix deadline in seconds to each pool. |
| `receive` | Accepts a CW20 token transfer. CW20 is a token contract interface. The transfer carries the same execute message encoded as base64 JSON. A token asset uses `{"token":{"contract_addr":"..."}}`. |
| `execute_swap_operation` | Only the router can call this handler. Each call spends the router’s **entire balance** of the offered asset. A separate transfer to the router can become part of someone else’s trade. |
| `assert_minimum_receive` | Subtracts the recipient’s previous balance from the final balance and rejects a shortfall. |

## Local verification

Start at the workspace root with the [development tools](../../../../CONTRIBUTING.md), the Rust Wasm target and [cosmwasm-check 2.2.12](../../../../docs/release.md). The script downloads the pinned upstream archive and verifies its checksum before compiling the tests.

```sh
bash contracts/ports/terra/terraswap-router/verify.sh
```

The script checks both release modules with the [phoenix-1 profile](../../../../packages/compiler/src/cli/chains.json) and writes the CWFiddle page. The profile uses the [Terra keeper’s capabilities](https://github.com/phoenix-directive/core/blob/acec79e3c2c3f0695dd98d8e4b9f5cf3424b2429/app/keepers/keepers.go#L465-L476). This is an offline check. No transaction goes to Terra.

The [comparison harness](tests/compare.rs) runs the upstream tests twice. It serializes the original messages into the generated entry points and checks the original assertions, including the bytes sent to pools. The [transaction test](tests/transactions.rs) uses the upstream factory, pools and CW20 contract in cw-multi-test. Both routers deliver 992 units for 1,000 offered. A minimum of 993 restores both pools and account balances. An expired deadline also reverses the trade.

## Source and differences

Terraform Labs, PTE. and DELIGHT LABS are the authors listed in the [router manifest](https://github.com/terraswap/terraswap/blob/0765e9144ebf20da97387a20c9f87d754dc17a34/contracts/terraswap_router/Cargo.toml). The [original implementation](https://github.com/terraswap/terraswap/tree/0765e9144ebf20da97387a20c9f87d754dc17a34/contracts/terraswap_router) declares [Apache-2.0](LICENSE). The [repository MIT notice](LICENSE-MIT) preserves the copyright of Terraform Labs, PTE.

The port stores a validated address under `validated_config`. Upstream stores canonical address bytes under `config`. **Use a fresh instance.** Migration with `{}` checks the contract name, version 0.1.0 and the port’s storage layout. It cannot upgrade an upstream instance.

Route validation keeps a list of outstanding outputs in place of the Rust hash map. Reverse quotes propagate failed queries as errors. The original unwraps the result. Generated errors can have a different outer wrapper. This example has no security review or deployment claim.

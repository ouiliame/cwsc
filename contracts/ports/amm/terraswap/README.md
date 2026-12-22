# TerraSwap pools and routing

TerraSwap’s router lets a trader exchange two assets even when no single pool holds both. It finds a pool for each step through a registry called the factory. In the [TerraSwap swap simulation](https://cwscript.com/simulate/?scenario=terraswap-route), Carol offers 1,000 `uaaa`. One pool pays the router in `ubbb` and another converts those coins to `uccc` for Bob.

This independent CWScript port targets **cosmwasm-std 1.5**. It connects the [TerraSwap 0.2.0 router](../../terra/terraswap-router/) to CWScript implementations of the factory and pools. You can inspect the [complete transaction sequence](scenario.json) or follow the calculations below.

## Native coins and CW20 tokens

A native coin is a balance the chain keeps for an account. A CW20 token is a balance kept by a token contract. The difference matters when a pool checks a deposit. Native funds arrive before the pool runs. The pool has to subtract the deposit to recover its previous reserves. With CW20, the pool requests the transfer after it has read the reserves.

[RouteFactory](src/RouteFactory.cws) needs the decimal precision of each asset. The owner registers a native denomination with `add_native_token_decimals`. The factory checks that it holds some of that coin. In the simulation Alice sends one unit with each registration. For a CW20 asset the factory queries the token contract.

## Pair creation and liquidity deposits

With both assets registered, Alice calls the factory to create the first pair. She sends 1,000,000 units of each coin with the following message.

```json
{
  "create_pair": {
    "assets": [
      { "info": { "native_token": { "denom": "uaaa" } }, "amount": "1000000" },
      { "info": { "native_token": { "denom": "ubbb" } }, "amount": "1000000" }
    ]
  }
}
```

[RoutePair](src/RoutePair.cws) creates a token to represent shares in its reserves. Once the pair knows the token address, the factory registers the pair and forwards the deposit. The factory keeps the one-unit verification balances separate. With a CW20 deposit the provider first grants the factory permission to transfer the tokens.

The initial supply of liquidity provider (LP) shares is the integer square root of the product of the two deposits. Here it is 1,000,000. The pool locks 1,000 shares and Alice receives 999,000. A caller can also create an empty pool with two zero amounts and deposit later.

Subsequent deposits preserve the reserve ratio. With equal reserves, a deposit of 100,000 `uaaa` and 150,000 `ubbb` leaves 50,000 `ubbb` unused. The pool refunds those coins. A `slippage_tolerance` of `"0.3"` rejects the deposit because the refund exceeds 30% of the offered `ubbb`. At `"0.4"` the deposit succeeds.

To redeem shares, send them to the pair with a `withdraw_liquidity` message. The pair checks both requested `min_assets` amounts before paying the provider and burning the shares. An optional `deadline` is a Unix timestamp in seconds. A transaction at the deadline has already expired.

## Swap fees and rounding

Each pool uses the constant product rule. For input reserve `x`, output reserve `y` and offer `a`, the gross output is `floor(a × y / (x + a))`. Each step takes a fee before passing its output to the next step.

| Pool | Offer | Gross output | Fee | Net output |
| --- | ---: | ---: | ---: | ---: |
| `uaaa` to `ubbb` | 1,000 | 999 | 3 | 996 |
| `ubbb` to `uccc` | 996 | 995 | 3 | 992 |

The 0.2.0 pair charges 0.3% and checks its rounding by multiplying the truncated fee by the reciprocal rate. That reciprocal also has limited precision. For a gross output of exactly 1,000, a fee of 3 converts back to 999. The pair adds one more unit to the fee and pays 996. [The comparison test](tests/liquidity.rs) sends an offer of 1,002 to the initial pool to exercise this boundary in both implementations.

## Router messages and rollback

The [router](../../terra/terraswap-router/src/TerraswapRouter.cws) accepts a sequence of `terra_swap` operations. Use `simulate_swap_operations` for a forward quote or `reverse_simulate_swap_operations` to work back from the desired payout. Each operation spends the router’s entire balance of the input asset. Funds transferred to the router separately could go to the next trader.

For `execute_swap_operations`, the router records the recipient’s balance before the swaps. Bob already holds 10,000 `uccc` and finishes with 10,992. A `minimum_receive` of `"993"` fails because he received only 992. That failure restores the balances of both pools and all participants.

The [native coin test](tests/liquidity.rs) uses the same messages as the simulation. [The CW20 test](tests/stack.rs) runs a second route from a native coin through a token contract to another native coin. It compares the fully generated contracts with the original Rust contracts, including reverse quotes and rollback on an expired deadline.

## Compatibility limits

Use fresh instances for these examples. The storage layout differs from the original contracts. The factory omits paginated listings. The pair supports up to 18 decimal places and checks attached funds more strictly. Some ratios use 128-bit decimals in place of 256-bit decimals, which limits extreme reserve ratios. Events and error details can differ.

[RouteToken](src/RouteToken.cws) implements balances, transfers, CW20 send messages, minting and burning. A holder can authorize another account to transfer a limited amount with a non-expiring allowance. The original token delegates execution to `cw20-base`. This subset omits expiring allowances, supply caps, marketing metadata and account enumeration.

The [router’s migration checks](../../terra/terraswap-router/#source-and-differences) apply to its own storage. None of these examples has a security audit. See [local verification](../README.md#local-verification) to reproduce the tests.

## Source and licenses

The original manifests credit Terraform Labs, PTE. and DELIGHT LABS. These adaptations follow [terraswap at 0765e91](https://github.com/terraswap/terraswap/tree/0765e9144ebf20da97387a20c9f87d754dc17a34). They also draw on the [CWScript TerraSwap example](../../../examples/terraswap/src/). The two MIT notices preserve copyright for [Terraform Labs, PTE. (2020)](LICENSE-MIT) and [William Chen (2023)](LICENSE-CWSCRIPT).

| CWScript source | Original Rust contract | License |
| --- | --- | --- |
| [RouteFactory](src/RouteFactory.cws) | [terraswap_factory 0.2.0](https://github.com/terraswap/terraswap/tree/0765e9144ebf20da97387a20c9f87d754dc17a34/contracts/terraswap_factory) | [MIT](LICENSE-MIT) |
| [RoutePair](src/RoutePair.cws) | [terraswap_pair 0.2.0](https://github.com/terraswap/terraswap/tree/0765e9144ebf20da97387a20c9f87d754dc17a34/contracts/terraswap_pair) | [MIT](LICENSE-MIT) |
| [RouteToken](src/RouteToken.cws) | [terraswap_token 0.0.0](https://github.com/terraswap/terraswap/tree/0765e9144ebf20da97387a20c9f87d754dc17a34/contracts/terraswap_token) | [MIT](LICENSE-MIT) |
| [TerraswapRouter](../../terra/terraswap-router/src/TerraswapRouter.cws) | [terraswap_router 0.2.0](https://github.com/terraswap/terraswap/tree/0765e9144ebf20da97387a20c9f87d754dc17a34/contracts/terraswap_router) | [Apache-2.0](LICENSE) |

[The test loader](tests/upstream.py) stages a copy of the shared router for compilation. It runs the original router cases and selected pair cases against both versions. [The pair adapters](tests/pair.rs) preserve the deadline, spread and withdrawal checks while accounting for differences in Rust types.

December 22, 2026

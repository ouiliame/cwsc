# Astroport pools and staking

Astroport’s exchange contracts let a trader swap assets against a pool of deposits. Pools can use different pricing rules. A **constant product** pool works with assets whose relative prices can vary widely. A **stable** pool lets traders exchange assets at close to one for one while the reserves stay near balance.

This independent CWScript port targets **cosmwasm-std 1.5**. The [swap simulation](https://cwscript.com/simulate/?scenario=astroport-route) uses both rules in one transaction. The [staking simulation](https://cwscript.com/simulate/?scenario=astroport-rewards) follows the shares that a depositor receives from the first pool. Both run locally with example assets.

## Pair creation

A pair is a contract that holds the two reserves. [AstroFactory](src/AstroFactory.cws) stores the code ID and fee settings for each pair type. A code ID selects a program that the runtime can instantiate. A caller can ask for a particular type when creating a pair. The factory can disable that type or reserve its creation for the owner.

Here is the request that creates the second pair in the [swap scenario](scenario.json). The binary `init_params` field is the base64 encoding of `{"amp":100}`.

```json
{
  "create_pair": {
    "pair_type": { "stable": {} },
    "asset_infos": [
      { "native_token": { "denom": "ubbb" } },
      { "native_token": { "denom": "uccc" } }
    ],
    "init_params": "eyJhbXAiOjEwMH0="
  }
}
```

The new pair first creates a token contract for liquidity provider (LP) shares. Its reply handler saves the token address. The factory then receives the pair address and queries the pair for both addresses. A `pair` query can list the two assets in either order. Creating another pool for the same assets in reverse order fails.

## Constant product swaps

[AstroXyk](src/AstroXyk.cws) takes its name from the equation `x × y = k`. The reserves are `x` and `y`. Before fees and rounding, the pool keeps their product `k` constant during a swap. Adding coins to `x` therefore reduces `y`. The trader receives the difference, less the fee.

For an offer of 10,000 `uaaa` against reserves of 1,000,000 each, the first pool computes the gross output as `floor(10,000 × 1,000,000 / 1,010,000)`, or 9,900 `ubbb`. The fee is 30 basis points. One basis point is 0.01%, so the pool keeps `floor(9,900 × 0.003)` or 29 units. The router now has 9,871 `ubbb`.

A `simulation` query quotes the output from an offer. A `reverse_simulation` query starts from the requested output and estimates the input. Both read the current reserves and query the factory for fees. Neither reserves a price for a later transaction.

## Stable swap invariant and amplification

[AstroStable](src/AstroStable.cws) inherits the deposit and swap handlers from `AstroXyk`. It overrides the calculation of the shares and the prices. The **amplification** parameter controls how closely the trade follows a one-for-one price near equal reserves. It is fixed at 100 in this scenario.

The stable pair calculates an invariant called `D` from both reserves. At equal reserves, `D` is their sum. The pair holds `D` fixed while it solves for the second reserve after adding the offer to the first. The two numerical solutions use Newton’s method, with a limit of 64 iterations each. The calculation keeps 18 fractional digits and stops when successive estimates differ by at most one base unit of a six-decimal asset.

The second pool receives 9,871 `ubbb`. It quotes 9,871 `uccc` before fees, keeps 4 units at 5 basis points and pays Bob 9,867. Because the fee remains in the pool, a fresh `{"query_compute_d":{}}` query after settlement returns 2,000,003, up from 2,000,000.

**Use six-decimal assets for this stable pair.** The port stores the registry address but does not look up asset precision. It accepts an integer amplification from 1 to 1,000,000. It omits changes to amplification over time and separate pool ownership.

## Liquidity shares

The first constant product deposit creates shares equal to the integer square root of the product of the deposits. The stable pair uses its initial `D`. Both pairs lock 1,000 shares in the pair itself and mint the remainder to the provider.

Later constant product deposits receive shares in proportion to the smaller contribution relative to its reserve. The default tolerance for a change in the deposit ratio is 0.5%. The stable pair uses the proportional increase in `D`. To redeem shares, send them to the pair with a `withdraw_liquidity` message. The pair pays out a proportional amount of each reserve and burns the shares.

[PoolShare](src/PoolShare.cws) implements the part of CW20 needed here. CW20 is the token contract interface used for balances and transfers. The pair can mint shares and holders can transfer them or send them with a message. This local token starts with zero supply and has no allowance or supply cap.

## Router settlement and error rollback

[AstroRouter](src/AstroRouter.cws) accepts one to 50 consecutive `astro_swap` operations. It looks up each pool in the factory and sends itself a message for each swap. The second message runs after the first pool has paid the router. The last pool pays the recipient directly.

The router records the recipient’s balance before execution. In its final reply handler it subtracts that balance from the new balance and returns the difference in `return_amount`. If the difference falls below `minimum_receive`, the handler returns an error and CosmWasm reverses the entire transaction.

For a multi-hop trade, set `minimum_receive` for the whole route. The router disables the individual price spread checks used for single swaps. Each step spends the router’s **entire balance** of its input asset. A transfer sent separately to the router can become part of another caller’s trade.

## Staking rewards

[AstroIncentives](src/AstroIncentives.cws) distributes rewards among pools by weight. Within each pool, it tracks the accumulated reward per staked share. When a position changes, the contract first calculates the amount owed on the previous balance. It keeps rewards accrued while a pool is empty for distribution after shares arrive.

In the [staking scenario](rewards.scenario.json), Alice stakes 100,000 shares before rewards begin at 10 `ureward` per second. After ten seconds she stakes another 100,000 shares for Bob with `deposit_for`. Alice has already earned 100. Over the next 20 seconds the two earn 100 each, and Alice claims 200.

Bob withdraws ten seconds later. He receives 150 in rewards along with his shares. Alice has another 50 pending. [RewardBank](src/RewardBank.cws) accepts payment requests only from the incentives contract and pays from a prefunded balance. It stands in for the vesting contract and has no release schedule.

## Compatibility limits

The port uses fresh storage and covers the messages exercised here. It has no security audit. See [local verification and the CosmWasm 2.0 changes](../README.md#cosmwasm-version).

- The factory requires explicit flags in each pair configuration. It omits pagination, deregistration and ownership transfer. The two pair implementations here cover XYK and stable pricing.
- The pairs accept two positive deposits and proportional withdrawals. They omit historical prices and balances, automatic staking and fee sharing beyond the factory’s maker fee. Generated events and errors can differ from upstream.
- Some ratios use 128-bit decimals where the Rust contracts use 256-bit decimals. The XYK quote uses an integer division. Extreme reserve ratios and amounts near rounding boundaries can produce differences.
- The router requires adjacent operations to agree on the intermediate asset. It omits `native_swap`. The pairs reject an explicit ask asset that disagrees with the pool.
- Staking covers CW20 LP tokens and a single protocol reward. External schedules, native LP deposits, controller and guardian operations, token blocking and migrations are outside this port.

## Source and tests

The contract manifests credit Astroport. The CWScript adaptations and comparison tests in this directory use [GPL-3.0-only](LICENSE). They follow [astroport-core at e5193b3](https://github.com/astroport-fi/astroport-core/tree/e5193b3903f01324424395022126d4e66258f887), including the [Apache-2.0](LICENSE-APACHE) message types from [astroport 4.0.4](https://github.com/astroport-fi/astroport-core/tree/e5193b3903f01324424395022126d4e66258f887/packages/astroport). The local share token and reward bank are simulation helpers.

| CWScript source | Original Rust contract | Selected upstream tests |
| --- | --- | --- |
| [AstroFactory](src/AstroFactory.cws) | [factory 1.7.0](https://github.com/astroport-fi/astroport-core/tree/e5193b3903f01324424395022126d4e66258f887/contracts/factory) | Initialization, updates and permissioned pair creation |
| [AstroXyk](src/AstroXyk.cws) | [pair 1.5.1](https://github.com/astroport-fi/astroport-core/tree/e5193b3903f01324424395022126d4e66258f887/contracts/pair) | Pool and share queries, spread limit and rounding |
| [AstroStable](src/AstroStable.cws) | [pair_stable 3.5.0](https://github.com/astroport-fi/astroport-core/tree/e5193b3903f01324424395022126d4e66258f887/contracts/pair_stable) | Pool and share queries and spread limit |
| [AstroRouter](src/AstroRouter.cws) | [router 1.2.1](https://github.com/astroport-fi/astroport-core/tree/e5193b3903f01324424395022126d4e66258f887/contracts/router) | Spread handling across multiple swaps |
| [AstroIncentives](src/AstroIncentives.cws) | [incentives 1.1.0](https://github.com/astroport-fi/astroport-core/tree/e5193b3903f01324424395022126d4e66258f887/contracts/tokenomics/incentives) | Staking, excessive withdrawal and unstaking |

[The test loader](tests/upstream.py) selects cases from the pinned archive. [The adapters](tests/compare.rs) pass upstream messages through the generated entry points and check error variants where the generated Rust type lacks equality. [The route tests](tests/route.rs) also compare the two numerical solutions with the original stable math at five amplification settings. [The staking tests](tests/staking.rs) use the same local pools and payment contract with each incentives implementation.

December 22, 2026

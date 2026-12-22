# Astroport and TerraSwap automated market makers

An automated market maker lets a trader exchange one asset for another using coins held by a smart contract. Those balances are the pool’s **reserves**. A swap changes both reserves, so the next trader usually gets a different price.

These CWScript ports let you follow a trade through two pools. Each pool can accept its part of the trade and still have to return the coins if the final payout is too small. You can try that in CWSimulate without a wallet.

## Swap simulations

Carol offers `uaaa` and asks the router to pay Bob in `uccc`. The router is a contract that sends the `ubbb` it receives from the first pool to the second pool. Each pool starts with 1,000,000 units of each asset. All denominations in the simulations are local examples.

| Simulation | Carol offers in `uaaa` | First pool pays in `ubbb` | Bob receives in `uccc` | Minimum that reverses the trade |
| --- | ---: | ---: | ---: | ---: |
| [Astroport XYK and stable swaps](https://cwscript.com/simulate/?scenario=astroport-route) | 10,000 | 9,871 | 9,867 | 9,868 |
| [TerraSwap multi-hop swaps](https://cwscript.com/simulate/?scenario=terraswap-route) | 1,000 | 996 | 992 | 993 |

Open either simulation and select the last transaction. Bob starts with 10,000 `uccc`. His balance after the Astroport trade is 19,867, but only the increase of 9,867 counts toward the minimum.

Set **Minimum payout (uccc)** to 9,868 in Astroport or 993 in TerraSwap. The final check fails. Compare the reserves with the previous block. Both pools have their coins back and Bob still has 10,000. Lower the minimum by one unit to let the trade through.

For the pricing calculations and the original sources, see [Astroport pools and staking](astroport/) and [TerraSwap pools and routing](terraswap/). The two examples use different offers and fees, so the payouts alone cannot tell you which curve gives a better price.

## Staking simulation

A liquidity provider deposits assets in a pool and receives tokens representing a share of its reserves. In the [Astroport staking simulation](https://cwscript.com/simulate/?scenario=astroport-rewards), Alice locks some of these tokens in a separate contract to earn rewards. She later stakes the same number for Bob. Change **Rewards per second** to see how much Alice earns in the ten seconds before Bob joins.

## CosmWasm version

The generated contracts target **cosmwasm-std 1.5**. This is an older interface to the CosmWasm runtime that executes WebAssembly smart contracts. In 2.0, `SubMsg` and `Reply` gained a `payload` field for data sent to a reply handler. Code that multiplies a `Uint128` by a `Decimal` can use `mul_floor` in 2.0 to keep the downward rounding used here. See the [official 1.5 to 2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200).

These independent ports use fresh storage. They have no security audit or deployment claim. Keep the [GPL-3.0-only Astroport sources](astroport/LICENSE) in their own project. [TerraSwap’s source table](terraswap/#source-and-licenses) identifies its MIT and Apache-2.0 components.

## Local verification

To run the comparisons, install the [workspace dependencies](../../../CONTRIBUTING.md), Rust and Python 3.12 or later. Run this command at the repository root.

```sh
bash contracts/ports/amm/verify.sh --native
```

The script downloads the two pinned upstream archives on first use and checks their SHA-256 digests before extraction. It generates Rust from the CWScript projects, runs selected upstream tests against both implementations and replays the [gallery scenarios](../../../packages/viz/README.md). The Rust transaction tests use `cw-multi-test`, which executes contracts together in a local blockchain model. [The gallery checks](replay.ts) run the CWScript sources through the interpreter.

For release builds, install the [Wasm target and checker versions](../../../docs/release.md#offline-profiles) and set `CWSC_CHECKERS` to their parent directory. The default checks use `cosmwasm-check` 2.2.12 for Terra and Osmosis and 3.0.12 for Neutron.

```sh
bash contracts/ports/amm/verify.sh
```

Use `--all-profiles` to check every [profile with a checker version](../../../packages/compiler/src/cli/chains.json). Each result reports whether the configuration matches a sampled chain or represents a proxy, a historical version or a stale sample. The check compares the compiled module with the recorded host capabilities offline. It cannot establish upload permission or successful execution on a live chain.

December 22, 2026

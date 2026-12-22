<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../../packages/brand/lockup-cosmwasm.svg">
  <img src="../../../packages/brand/lockup-cosmwasm-light.svg" width="338" alt="CWScript targets CosmWasm 1.5">
</picture>

# CosmWasm contract examples

A smart contract is a program that keeps its own records on a blockchain. When it receives a message, it can update those records and ask other programs to act. These examples let you follow a transaction through the contracts involved and see which changes survive a failed call.

Start with a [payment from a shared account](https://cwscript.com/simulate/?scenario=fixed-multisig&block=5). The account holds 12 coins. Its voters approve a payment of 15. The transfer fails, so the proposal stays approved. After Bob adds eight coins, Carol can execute the same proposal without another vote.

[Compare payments of 15 and 10](https://cwscript.com/simulate/?scenario=fixed-multisig&block=5&compare=1&a.amount=15&p.amount=10), or change **Payment in uwork** to 10 yourself. The first attempt after approval now succeeds. The last attempt fails because the shared account has already paid the printer. In both runs the printer gets paid once.

## Contract scenarios

The gallery runs CWScript in the browser on a fresh simulated chain. The numbers are in base units, the smallest whole units the contracts count. The names and balances belong to the simulation.

| Contract guide | Behavior to inspect | Simulation |
| --- | --- | --- |
| [CW3 fixed multisig](cw3/) | A group approves one payment by voting with different weights. | [Retry a payment](https://cwscript.com/simulate/?scenario=fixed-multisig) |
| [CW4 group](cw4/) | An observer receives the old and new weights when membership changes. | [Inspect a membership update](https://cwscript.com/simulate/?scenario=group-hooks) |
| [CW20 staking](cw20-stake/) | Rewards raise the value of a share before a second depositor arrives. | [Change the first reward](https://cwscript.com/simulate/?scenario=staking-shares) |
| [Payment stream](stream/) | The recipient earns a fraction of the deposit each second. | [Change a withdrawal](https://cwscript.com/simulate/?scenario=linear-stream) |
| [Mirror mint](mirror/) | A borrower deposits collateral to issue tokens and burns them to repay the debt. | [Close a position](https://cwscript.com/simulate/?scenario=mirror-mint) |
| [NFT marketplace](market/) | The marketplace holds a unique token until the buyer pays or the seller cancels. | [Change the purchase price](https://cwscript.com/simulate/?scenario=nft-escrow) |
| [LoTerra lottery](lottery/) | Several tickets can belong to one player, even when someone else pays. | [Register tickets](https://cwscript.com/simulate/?scenario=lottery-tickets) |
| [Liquid staking hub](hub/) | A holder transfers a receipt that another account can redeem after a delay. | [Redeem receipts](https://cwscript.com/simulate/?scenario=liquid-hub) |
| [ICNS name service](names/) | One name can have a different destination on each chain. | [Change the primary name](https://cwscript.com/simulate/?scenario=name-resolver) |

All nine examples adapt selected operations from published Rust contracts. Each guide links to the exact revision and identifies the changes. These independent teaching contracts have no security audit or endorsement from the upstream projects or chains. Use them only with simulated funds.

## CosmWasm version and chain profiles

CWScript targets the older **`cosmwasm-std` 1.5** API. These examples use 1.5.11 in the native tests. In 2.0 the Rust expression that multiplies a `Uint128` by a decimal becomes a call to `mul_floor`. The [migration guide](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) also covers changes to address comparisons and reply payloads. This collection has no 2.x build target.

A chain profile records a network's WebAssembly checks. The [release script](release.sh) checks each module against every [profile](../../../packages/compiler/src/cli/chains.json) marked `matched`. That label means the checker corresponds to the virtual machine and contract settings at the network revision in the profile. A passing result describes the module. Upload permissions and execution on a live network require separate tests.

On December 22, 2026, all 12 modules passed the nine matched profiles below. The checker version identifies the network tool. The generated code still targets `cosmwasm-std` 1.5.

| Offline checker | Chain IDs |
| --- | --- |
| 2.2.12 | `osmosis-1`, `phoenix-1` |
| 2.3.7 | `coreum-mainnet-1` |
| 3.0.10 | `juno-1` |
| 3.0.11 | `pio-mainnet-1` |
| 3.0.12 | `chihuahua-1`, `columbus-5`, `mantra-1`, `neutron-1` |

The examples use the standard bank and contract interfaces. The denomination names in the simulations are test inputs. A network may use different denominations.

## Run the comparisons

From the repository root, install the [workspace prerequisites](../../../CONTRIBUTING.md) including Cargo. Run the following command to generate fresh Rust crates and compare their behavior with the gallery.

```sh
bash contracts/ports/classics/verify.sh
```

[The recorder](tests/replay.ts) tries every setting on each slider, starting with the default. It checks which steps fail and saves the resolved messages under each project's ignored `build/` directory. [The Rust harness](tests/support/mod.rs) replays the calls in a new `cw-multi-test` application. After each call it checks the bank balances and selected queries, including queries after rejected transactions.

The tests also run the same sequences against the original CW3, CW4, CW20 stake, vesting, ICNS resolver and marketplace contracts. The token in the gallery is [TerraswapToken](../../examples/terraswap/src/TerraswapToken.cws). The Rust tests use `cw20-base` with the same minter and zero initial supply. The [hub tests](hub/tests/bonding.rs) run in a separate GPL package.

Mirror, LoTerra and Eris use selected inputs and expected results from the original suites. Their simulations replace external services, so a matching result covers only the operation described in each guide.

Run [the original Rust tests](upstream.sh) separately with Cargo, Bash, curl, tar, cmp and sed. The script downloads pinned archives into ignored build directories and compares each license and notice with its source. It omits email addresses from notices. Append a suite name such as `mirror` to run just that suite.

```sh
bash contracts/ports/classics/upstream.sh
```

The script narrows the Mirror and Eris workspaces to the relevant contracts. It pins Mirror's TerraSwap dependency to 2.4.0 and omits an unused Go integration dependency from DAO DAO's Rust test helpers. It leaves the Rust sources and assertions intact.

With the [Wasm target and profile checkers](../../../docs/release.md) installed, run the release checks. Each module should report `1 passed offline` for each profile. To check only Juno, append `juno-1` to the command.

```sh
bash contracts/ports/classics/release.sh
```

## Source licenses

Each upstream license applies to the adaptation and its corresponding test cases. The [Eris hub](hub/) retains GPL-3.0-or-later in its own directory and Cargo package. The other guides link to their own licenses and any notices. The shared test driver uses the [repository license](../../../LICENSE).

December 22, 2026

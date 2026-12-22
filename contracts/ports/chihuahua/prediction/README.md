# Chihuahua prediction rounds

A prediction round records whether each player expects a price to rise or fall. The operator supplies a starting price when entries close and an ending price one interval later. If both sides entered and the price changed, winners share the pool after a fee. A tie or a round with entries on only one side returns each player's stake.

This [CWScript port](src/Prediction.cws) follows ChihuahuaChain's [HUAHUA Prediction contract](https://github.com/ChihuahuaChain/predict/tree/fe07b4372e88bcaba180e3c8f58e7ff06014c774/contracts/prediction). The [upstream manifest](https://github.com/ChihuahuaChain/predict/blob/fe07b4372e88bcaba180e3c8f58e7ff06014c774/contracts/prediction/Cargo.toml) names ChihuahuaChain as author and specifies [Apache 2.0](LICENSE). That revision includes no additional copyright notice. This independent example uses mock prices and balances. It has no deployment or security review.

## Replay a settlement in CWFiddle

Import [prediction.cwfiddle.json](prediction.cwfiddle.json) into Studio to inspect the completed local round. To change the messages, open the generated `build/fiddle.html`.

1. Alice has entered 10 units on a price increase. Run `bet_bear` as Bob to put 30 units on a decrease.
2. Advance 300 seconds. Select `admin` and run `genesis_lock_round`. The initial price is 100.
3. Advance another 300 seconds and run `execute_round`. A price of 101 closes round 1 and locks round 2.
4. Query `pending_claims` for Alice. The 5% fee leaves 38 units. Run `claim` as Alice with `{"epochs":[1]}`. A second claim for round 1 fails.

Only the operator supplies prices. A price more than 60 seconds away from the mock block time fails. If the operator misses the close, a player can request a refund after the 30-second allowance has elapsed.

## Messages and storage

The [original JSON messages](https://github.com/ChihuahuaChain/predict/blob/fe07b4372e88bcaba180e3c8f58e7ff06014c774/contracts/prediction/src/msg.rs) use integer seconds and decimal strings for prices and token amounts. A fee of 500 basis points means 500 parts in 10,000.

| Role | Execute messages |
| --- | --- |
| Player | `bet_bull`, `bet_bear`, `claim` |
| Operator | `genesis_start_round`, `genesis_lock_round`, `execute_round` |
| Admin or operator | `pause`, `unpause` |
| Admin | `update_config` while paused, `set_operator`, `propose_admin`, `claim_treasury` |
| Proposed admin | `accept_admin` |

Queries include `config`, `status`, `round`, `rounds`, `user_bets`, `pending_claims`, `user_stats` and `leaderboard`. The leaderboard orders addresses. History pages show the newest rounds first and stop at 100 entries. Pending claims scan at most 500 recent entries and return the matching IDs in ascending order.

The port indexes bets by account and round. It uses separate storage items for the timing flags and its own CW2 version. The empty migration message updates that version on this layout only. Start with fresh storage. Event names and error text differ. The unused Pyth price source is absent.

## Compatibility tests

The original lockfile selects cosmwasm-std 2.3.4. CWScript targets **cosmwasm-std 1.5**. [CosmWasm 2.0](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) added reply payloads and requires Bech32 addresses for validation in tests. The replay uses the original address generator with the 1.5 test host.

From the repository root with the [release prerequisites](../../../../docs/release.md) and cosmwasm-check 3.0.12 installed, run the following commands.

```sh
bun contracts/ports/chihuahua/prediction/test.ts
bun contracts/ports/chihuahua/prediction/session.ts
bun contracts/ports/chihuahua/stakedrop/fiddle.ts
```

The first command verifies the pinned source archive and runs the [same 13 tests](https://github.com/ChihuahuaChain/predict/blob/fe07b4372e88bcaba180e3c8f58e7ff06014c774/contracts/prediction/src/tests.rs) on both implementations. The [test bridge](bridge.rs) translates generated Rust errors into the variants that the original tests compare. The original message types serialize requests and decode responses. The release checker uses the offline `chihuahua-1` profile. The remaining commands replay the saved session and build the local CWFiddle pages.

# Liquid staking hub

A liquid staking hub gives depositors transferable receipts for their share of a pool. When rewards increase the pool balance, each receipt can buy back more of the underlying asset. The simulation keeps the deposited coins in the hub and uses a donation to represent rewards.

[Run the hub](https://cwscript.com/simulate/?scenario=liquid-hub) · [CWScript](src/LiquidHub.cws) · [Messages](scenario.json)

## Receipt exchange rate

The first deposit of 1,000,000 uluna creates 1,000,000 receipts. A donation of 25,000 raises the value of each receipt to 1.025 uluna. The next depositor contributes 12,345 uluna and names a different recipient. That account gets 12,043 receipts after rounding down.

The [Eris bonding test](https://github.com/erisprotocol/contracts-terra/blob/ad7c0cfd9067d99300da67679ba02306f1a3af40/contracts/hub/src/testing/tests_uniform.rs) supplies those numbers through mock validator balances. The [local test](tests/bonding.rs) checks the recipient's actual token balance.

## Unbonding period

The first depositor transfers 40,000 receipts to another account. That holder sends them back with a `queue_unbond` request. Unbonding is the waiting period before the holder can withdraw. The hub burns the receipts and sets aside 41,000 uluna at the current rate. A withdrawal one block later fails. The next block reaches the deadline. [Compare donations of 25,000 and 50,000](https://cwscript.com/simulate/?scenario=liquid-hub&block=9&compare=1&a.reward=25000&p.reward=50000) to see the effect on the final payout.

The port preserves the [mint and redemption math](https://github.com/erisprotocol/contracts-terra/blob/ad7c0cfd9067d99300da67679ba02306f1a3af40/contracts/hub/src/math.rs) and selected message fields. It replaces validator delegation and batch processing with one pending claim per recipient. It omits reward harvesting, validator penalties, fees and reconciliation. The initializer accepts an existing token, a denomination and a delay. The four fields in `state` describe only the local pool.

Adapted December 22, 2026 from [Eris staking hub 1.8.0](https://github.com/erisprotocol/contracts-terra/tree/ad7c0cfd9067d99300da67679ba02306f1a3af40/contracts/hub) by the Eris Protocol developers. The hub source, scenario and adapted tests remain under [GPL-3.0-or-later](LICENSE) in this separate [Cargo package](Cargo.toml).

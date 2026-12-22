# CW20 staking shares

CW20 is a token interface for CosmWasm contracts. A stake pool holds tokens for depositors and records how many shares each depositor owns. Someone who adds a reward increases the tokens behind each share without creating more shares.

[Run the stake pool](https://cwscript.com/simulate/?scenario=staking-shares) · [CWScript](src/StakePool.cws) · [Messages](scenario.json)

## Share price and withdrawals

Alice deposits 100 tokens and receives 100 shares. She sends another 100 as a reward. The pool now holds two tokens per share, so Bob's deposit of 100 buys 50 shares.

The next reward adds 90 tokens. Bob redeems 25 of the 150 shares for one sixth of the 390 tokens in the pool. His wallet receives 65. [Increase the first reward to 300](https://cwscript.com/simulate/?scenario=staking-shares&block=8&compare=1&a.reward=100&p.reward=300). Bob’s deposit now buys 25 shares.

The share count is a snapshot taken at the start of each block. Bob stakes at block 7. His stake already has a value, but the count first shows his shares at block 8. Omitting the height on `staked_balance_at_height` still selects the start of the current block.

## Token messages

Send tokens to the pool with the CW20 `send` operation. Its `msg` field holds the base64 encoding of `{"stake":{}}` for a deposit or `{"fund":{}}` for a reward. The pool accepts the resulting `receive` message only from its configured token. The amount in `unstake` counts shares.

This version has immediate withdrawals and no owner. It omits delayed claims, hooks and administrative operations. It rejects funding before the first stake and deposits too small to buy a share. The [comparison](../tests/compare.rs) follows the two rewards and partial withdrawal in [`test_auto_compounding_staking`](https://github.com/DA0-DA0/dao-contracts/blob/92c44e593e6a0677a437e028514ce207efbd4d66/contracts/staking/cw20-stake/src/tests.rs).

Adapted December 22, 2026 from [cw20-stake 2.7.1](https://github.com/DA0-DA0/dao-contracts/tree/92c44e593e6a0677a437e028514ce207efbd4d66/contracts/staking/cw20-stake). The package credits Ben2x4. Copyright 2022 DAO DAO. [BSD-3-Clause](LICENSE)

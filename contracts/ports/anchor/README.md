# Anchor money market

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../../packages/brand/lockup-cosmwasm.svg">
  <img src="../../../packages/brand/lockup-cosmwasm-light.svg" width="338" alt="CWScript targets CosmWasm 1.5.">
</picture>

December 22, 2026

Anchor was a lending market on Terra. Depositors supplied coins that other people could borrow. A borrower had to lock tokens as collateral so the market could sell some of them if the loan grew too large for the collateral to cover.

[Open the money market simulation](https://cwscript.com/simulate/?scenario=anchor) to follow one loan through six CWScript contracts. A contract is a program that keeps its own records and sends messages to other contracts. The replay shows how a change in one price affects both the borrower's debt and the depositor's share of the market.

This unaudited port targets **cosmwasm-std 1.5** and uses simulated accounts and rates for local study. CWScript is independent of Anchor Protocol and CosmWasm.

## Loan limits and liquidation

The [23-step replay](scenario.json) opens at step 22, when a bidder buys part of Bob's collateral. Select step 18 to see the loan before the price falls. Amounts use `uusd`, the smallest unit of the simulated currency.

Bob locks 100,000 collateral units. The oracle, a contract that records prices from authorized accounts, quotes 12 uusd per unit. The market lets Bob borrow up to half the value of his collateral, or 600,000 uusd. He borrows 500,000.

The chart shows **loan health**, the borrowing limit divided by the debt. A reading below 1 means a bidder can liquidate the loan. The chart has no reading before Bob borrows.

| Step | Transaction | Limit (uusd) | Debt (uusd) | Locked units |
| --- | --- | ---: | ---: | ---: |
| 18 | Bob borrows 500,000 uusd | 600,000 | 499,999 | 100,000 |
| 20 | The oracle price falls to 8 uusd | 400,000 | 500,999 | 100,000 |
| 21 | The overseer settles interest | 400,000 | 501,499 | 100,000 |
| 22 | The bidder buys 42,090 units | 231,640 | 185,314 | 57,910 |

The first debt reading is one unit below the amount Bob received. Anchor tracks interest with a running multiplier called the interest index. To calculate a borrower's debt, it multiplies the principal by the current index, rounds down to whole units, then divides by the index recorded at the last loan change and rounds down again.

The [comparison test](tests/compare.rs) checks that both versions return 499,999 and refund one unit if Bob immediately repays 500,000.

At step 22 the bidder pays 319,884 uusd after a 5% discount. The liquidation contract sends a 3,198 uusd fee to the overseer and 316,686 uusd to the market. The market measures how much arrived and credits Bob for that amount. Interest accrues between steps.

### Bid balance and transaction rollback

[Open the bid simulation](https://cwscript.com/simulate/?scenario=anchor-bid) and move the price from 8 to 16. This [shorter replay](bid.scenario.json) fixes the sale at 42,090 units so you can vary just the price. Ordinary accounts stand in for custody, the market and the yield reserve.

At 16 uusd per unit, the sale costs 639,768 uusd. The bidder has set aside only 600,000. The bid contract rejects the sale, which reverses the entire token transfer. The bidder keeps the full bid balance and all 42,090 units remain in custody.

## aUST exchange rate

Alice receives aUST when she deposits coins. Each aUST unit represents a share of the market. Alice can earn interest while her token balance stays the same because each share can buy back more coins.

The market adds its cash to outstanding loans including interest, subtracts the amount set aside for the collector, then divides by the number of shares.

```text
uusd per aUST unit = (cash + total_liabilities - total_reserves) / aUST supply
```

When Alice deposits, the market excludes the coins she just sent from the price calculation. Otherwise her own deposit would make each share more expensive before she received any.

At step 12, her 1,000,000 uusd buys 1,000,000 units. With the market's initial shares, the supply is now 2,000,000.

At step 23 Alice returns 100,000 units. At the new exchange rate of about 1.003079, she receives 100,307 uusd after rounding down. She still holds 900,000 units.

## Yield reserve and epoch operations

The interest model sets a base borrowing rate and raises it as a larger share of the market's assets goes out on loan. At step 18, borrowers hold a quarter of the assets. The base rate of 0.00075 plus a quarter of the 0.001 multiplier gives a borrowing rate of 0.001 per block.

The overseer holds a separate balance called the **yield reserve**. It can transfer coins to the market when borrowers pay less interest than the deposit policy calls for. An **epoch** is the interval between settlements, with a minimum of four blocks in this example.

Step 17 records the starting exchange rate of 1. By step 21 the market has earned 1,500 uusd, enough to bring the rate to 1.00075. The threshold of 0.001 per block calls for 8,000 uusd over four blocks on the original 2,000,000 uusd of deposits.

The shortfall is 6,500 uusd. The overseer can spend at most 20% of its 20,000 uusd balance, so it sends 4,000. The exchange rate rises to **1.00275** and the reserve falls to 16,000 uusd. The next step's liquidation fee brings the reserve back to 19,198.

A direct contribution through `fund_reserve` raises the balance used as the starting point for the next epoch. This keeps contributions separate from earnings that the overseer shares with the collector. On a longer schedule, the overseer can adjust the deposit rate according to changes in the reserve. The [overseer test](tests/compare.rs) advances far enough to exercise that adjustment.

## Contract messages

The [shared declarations](src/Messages.cws) describe calls between contracts. The [replay file](scenario.json) contains the JSON and attached coins for each transaction. A query reads state without changing it. For example, sending `{"borrow_limit":{"borrower":"bob"}}` to the overseer at step 22 returns a limit of `"231640"`.

| Contract | Execute messages and token callbacks | Queries |
| --- | --- | --- |
| [Market](src/AnchorMarket.cws) | `register_contracts`, `deposit_stable`, `receive` with `redeem_stable`, `borrow_stable`, `repay_stable`, `repay_stable_from_liquidation`, `execute_epoch_operations` | `state`, `borrower_info`, `epoch_state` |
| [Overseer](src/AnchorOverseer.cws) | `whitelist`, `lock_collateral`, `unlock_collateral`, `liquidate_collateral`, `fund_reserve`, `execute_epoch_operations`, `update_epoch_state` | `borrow_limit`, `collaterals`, `health`, `epoch_state`, `dynrate_state`, `config` |
| [Interest model](src/AnchorInterestModel.cws) | `update_config` | `config`, `borrow_rate` |
| [Base custody](src/AnchorCustody.cws) | `update_config`, `receive` with `deposit_collateral`, `withdraw_collateral`, `lock_collateral`, `unlock_collateral`, `liquidate_collateral`, `distribute_rewards` | `config`, `borrower` |
| [Oracle](src/AnchorOracle.cws) | `update_config`, `register_feeder`, `feed_price` | `config`, `feeder`, `price` |
| [Liquidation](src/AnchorLiquidation.cws) | `submit_bid`, `retract_bid`, `receive` with `execute_bid` | `config`, `bid`, `liquidation_amount` |

## Differences from Anchor

The source is [Anchor Protocol's April 30, 2022 revision](https://github.com/Anchor-Protocol/money-market-contracts/tree/e8853fab785cffeb4016a02923a7fd26134f63ad). A [later market revision](https://github.com/Anchor-Protocol/money-market-contracts/blob/c5b8d6672d76da78db3a7f2b271a53db24b75537/contracts/market/src/contract.rs#L157-L168) returns `Deprecated` for ordinary borrowing, repayment and epoch operations. The earlier revision lets the tests exercise those paths.

- The market uses `uusd` and the overseer accepts one collateral token. The liquidation quote can price several assets, but settlement uses individual bids from Anchor's `liquidation` contract. The separate `liquidation_queue` is outside this port.
- The [TerraSwap example token](../../examples/terraswap/src/TerraswapToken.cws) supplies both token instances. The market creates aUST and mints the initial shares in its reply handler. Anchor sets initial balances when it creates the token.
- Amounts and fixed-point decimals use 128 bits here. Anchor used 256 bits for much of its accounting. The port has a smaller range and keeps 18 fractional digits for rates.
- The local bank has no Terra treasury tax. Only the bid contract accepts optional `tax_rate` and `tax_cap` inputs for comparison with historical tax calculations. Both default to zero.
- Base custody has no staking adapter. The port accepts the reward and distribution settings used during setup but omits ANC emissions, claims and distribution. The market's `state` and `borrower_info` responses omit reward fields.
- The overseer's `config` returns the two deposit rates. The `health` query is an addition for the chart. Some administrative updates, list queries and migrations are absent. Storage layout, address checks, errors and events differ. The market restricts contract registration to its owner.

The original contracts use CosmWasm 0.16. CWScript generates Rust for **cosmwasm-std 1.5**. Moving that Rust to 2.x would require changes. For example, the [official 2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) replace integer multiplication by a decimal with `mul_floor` and require valid Bech32 addresses in tests that validate addresses.

## Run the comparisons

The gallery runs both scenarios in the CWScript interpreter. To print their default transactions after [setting up the workspace](../../../CONTRIBUTING.md), run this command from the repository root.

```sh
bun packages/viz/check.ts contracts/ports/anchor/scenario.json contracts/ports/anchor/bid.scenario.json
```

The full verification also needs Git, Rust with the `wasm32-unknown-unknown` target and two [offline checkers](../../../docs/release.md#offline-profiles). Set `CWSC_CHECKERS` to the directory containing `3.0.12/bin/cosmwasm-check` for `columbus-5` and `2.2.12/bin/cosmwasm-check` for `phoenix-1`.

```sh
bash contracts/ports/anchor/verify.sh
```

The [script](verify.sh) fetches the pinned source into the ignored build directory and runs the six original Rust suites. Eight [paired tests](tests/compare.rs) compare selected cases with the generated Rust. Three [integration tests](tests/scenario.rs) run the generated contracts together using `cw-multi-test`. One checks every chart reading against the [interpreter](tests/replay.ts) across five versions of the loan.

The script builds six WebAssembly modules and runs `cwsc check --chain` on each for both profiles. These checks inspect the modules offline. They give no evidence of a deployment or successful execution on a public chain.

## Source and licenses

© 2021 Anchor Protocol. The upstream [repository license](LICENSE) is Apache 2.0. The six contract manifests specify [MIT](LICENSE-MIT). The [notice](NOTICE) credits the contributors to the original contracts and their shared package.

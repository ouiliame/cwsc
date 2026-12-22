# Mars Red Bank and Credit Manager

December 22, 2026

Red Bank is a lending pool. A lender supplies coins to the pool and earns interest when someone borrows them. The borrower leaves other coins in the pool as collateral. If their value falls too far, another person can pay off part of the debt in exchange for some of that collateral. This is called liquidation.

[Open the liquidation in CWSimulate](https://cwscript.com/simulate/?scenario=mars-credit) to see how much of a payment the bank accepts and how much it returns. The simulation runs in your browser. The prices and balances are examples.

This independent CWScript port covers part of [Mars Protocol 2.1.0][mars]. It targets **`cosmwasm-std` 1.5**. Use it for local study only.

## Borrowing limit and liquidation threshold

Alice uses a credit account to lend 1,000 `uosmo` to Red Bank. The oracle, a contract that supplies prices, values each `uosmo` at 10 `uusdc`. These are the smallest units of the two coins in the simulation. Alice's collateral is worth 10,000 `uusdc`.

The bank lets Alice borrow up to 70% of that value. She borrows 6,000 `uusdc`. At step 14 she asks for another 1,100. The bank rejects the request because 7,100 exceeds her limit of 7,000. The credit account rolls back the whole transaction, so Alice still owes 6,000.

The liquidation threshold is higher, at 80%. The **[health factor][health]** is the value of the collateral at that threshold divided by the debt. For several assets the bank applies each asset's threshold before adding the values. A liquidator can step in only when the result is below 1. In the lending chart, select step 15 to see the effect of interest and a lower price.

| Step | Price in uusdc per uosmo | Collateral in uosmo | Debt in uusdc | Health factor |
| --- | ---: | ---: | ---: | ---: |
| 13. Initial loan | 10 | 1,000 | 6,000 | 1.3333 |
| 15. Half a year later | 7 | 1,000 | 6,132 | 0.9132 |
| 16. After liquidation | 7 | 137 | 639 | 1.2003 |

Change the price to 8. The threshold value rises to 6,400 `uusdc`, enough to cover the debt. The bank rejects Bob's liquidation and returns his payment. His withdrawal also fails because he never received any collateral.

## Liquidation payment and refund

Set the price back to 7 and Bob's payment to 6,500 `uusdc`. At that price the threshold value is 5,600 `uusdc`. Red Bank limits the repayment so that Alice's health factor returns to approximately 1.2, the target set in step 1.

The [liquidation calculation][liquidation] increases Bob's bonus as the health factor falls. Here the bonus reaches its 10% cap. Each unit Bob repays removes 1.1 units of collateral value, so the threshold value falls by `0.8 × 1.1 = 0.88` units before rounding.

To find the repayment limit, the bank first multiplies the debt by the target and rounds down to 7,358. The gap between that value and 5,600 closes by `1.2 − 0.88 = 0.32` per unit repaid. Dividing 1,758 by 0.32 and rounding down gives a limit of **5,493 uusdc**. The bank also caps the payment at the outstanding debt and the amount the collateral can cover.

The bank refunds 1,007 `uusdc`. Bob started with 7,000 and kept 500 in his wallet, so the chart shows a balance of 1,507. Alice gives up 863 `uosmo` of collateral. The bank credits Bob with shares worth 862 `uosmo` and the fee collector with shares worth 1 `uosmo` from the bonus. Step 17 converts Bob's shares to coins in his wallet.

## Interest and share rounding

At the start of the loan Alice borrows half the 12,000 `uusdc` in the pool. This fraction is the market's *utilization*. The [interest rate model][rates] raises the annual borrowing rate from 0% to 7% as utilization rises to 80%. Above 80% the rate rises more steeply, reaching 52% at full utilization.

At 50% utilization the annual rate is 4.375%. After half a year the debt is 6,131.25 `uusdc`, which the bank rounds up to 6,132.

Red Bank tracks a balance as a number of shares and an [index][index], the multiplier that accounts for accumulated interest. A balance query projects the index to the current block time. The next transaction that changes the market records the new index and credits the reserve.

For a rounding example, set the price to 6 and the payment to 5,500. The bank accepts the entire payment. Subtraction gives 632, yet the debt query returns **633**. Red Bank rounds up when it converts 632 into debt shares at an index of 1.021875. Converting those shares back leaves a fraction above 632, so the bank rounds up again. The [comparison test](tests/upstream/bank.rs) checks this result against Mars.

## Supported messages

The [scenario](scenario.json) contains the complete JSON messages and the coins attached to each call. The contracts accept native coins and use direct contract addresses. The [shared types](src/Types.cws) define the messages and responses that cross contract boundaries.

| Contract | Execute messages | Queries |
| --- | --- | --- |
| [Red Bank](src/RedBank.cws) | `init_asset`, `deposit`, `withdraw`, `borrow`, `repay`, `liquidate` | `market`, `markets`, `user_position`, `user_collateral`, `user_collaterals`, `user_debt`, `user_debts` |
| [Credit Manager](src/CreditManager.cws) | `create_credit_account`, `update_credit_account`, `repay_from_wallet` | `positions` |
| [Parameters](src/Params.cws) | `update_asset_params` with `add_or_update`, `update_target_health_factor` | `asset_params`, `target_health_factor` |
| [Oracle](src/Oracle.cws) | `set_price_source` with `fixed` | `price` |

Red Bank also converts coin amounts to shares through `scaled_liquidity_amount` and `scaled_debt_amount`. The reverse queries are `underlying_liquidity_amount` and `underlying_debt_amount`.

## Differences from Mars 2.1.0

The main difference concerns [account ownership][manager]. Each Credit Manager instance holds one default account, ID `"1"`, for the address that created the instance. Mars uses transferable account tokens and a privileged credit line. Here Red Bank treats the manager's address as an ordinary borrower. Only assets the account lends to Red Bank count as collateral. Liquidation goes directly through Red Bank.

An account update accepts `deposit`, `lend`, `borrow`, `reclaim` and `withdraw` actions. Each update can include one funded deposit. Reclaim requires an exact amount. Anyone can repay from a wallet. The debt shares in `positions` are Red Bank shares. The port omits vaults, swaps and high leverage strategies.

[Red Bank][bank] supports up to 16 markets. All deposits count as collateral, and the [deposit cap][params] counts funds supplied to Red Bank alone. The port omits incentives and the address registry. The [oracle][oracle] accepts positive fixed prices from its owner, with the base price fixed at 1. Both ordinary and liquidation queries use the same price. There is no live market feed.

## CosmWasm compatibility

The original lockfile selects `cosmwasm-std` 1.5.7. The port's native tests use 1.5.11. CosmWasm 2.0 changed integer multiplication by decimals to use `mul_floor` and requires valid Bech32 addresses in tests that validate addresses. See the [official migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200). This port has no 2.x build target.

## Run the comparison tests

From the repository root, use the [interpreter tests](tests/scenario.test.ts) to check every price and payment combination. The [native tests](tests/credit.rs) run the same default messages against the generated Rust contracts in `cw-multi-test`.

```sh
bun test contracts/ports/credit/tests/scenario.test.ts
bun run cwsc build contracts/ports/credit
cargo test --locked --manifest-path contracts/ports/credit/Cargo.toml
contracts/ports/credit/verify-upstream.sh
```

The [comparison script](verify-upstream.sh) needs Git, Python 3 and network access on its first run. It unpacks the pinned Mars revision into a temporary directory and checks that its license matches this copy. Two Git dependencies use mirrors at their original locked commits.

The script runs the original Rust suites, then [changes the test setup](tests/upstream/replay.py) to run six liquidation cases and four account cases against the port with the original assertions. Two [additional tests](tests/upstream/bank.rs) compare wallet operations on both banks. One checks the two half-year loans. The other starts with a withdrawal before the oracle publishes a price, then checks a partial repayment and the refund on an overpayment.

To check the compiled WebAssembly against the Osmosis profile, run the following commands with the repository's chain checkers installed.

```sh
bun run cwsc build --release contracts/ports/credit
for wasm in contracts/ports/credit/build/mars-*/contract.wasm; do
  bun run cwsc check --chain osmosis-1 "$wasm"
done
```

This checks each module offline. It does not submit a transaction to Osmosis.

## Source and license

The port uses [Mars Protocol contracts at commit `216e0a83140f9fed7927d4db8c3997113a79bda4`][mars], preserved in a fork of `mars-protocol/contracts`. The [NOTICE](NOTICE) lists the upstream authors and the date of the changes. The code and tests in this directory retain the [GNU General Public License, version 3 or later](LICENSE).

[mars]: https://github.com/davidwoood/contracts/tree/216e0a83140f9fed7927d4db8c3997113a79bda4
[bank]: https://github.com/davidwoood/contracts/tree/216e0a83140f9fed7927d4db8c3997113a79bda4/contracts/red-bank
[manager]: https://github.com/davidwoood/contracts/tree/216e0a83140f9fed7927d4db8c3997113a79bda4/contracts/credit-manager
[rates]: https://github.com/davidwoood/contracts/blob/216e0a83140f9fed7927d4db8c3997113a79bda4/packages/types/src/red_bank/interest_rate_model.rs
[health]: https://github.com/davidwoood/contracts/blob/216e0a83140f9fed7927d4db8c3997113a79bda4/packages/health/src/health.rs
[index]: https://github.com/davidwoood/contracts/blob/216e0a83140f9fed7927d4db8c3997113a79bda4/packages/interest-rate/src/lib.rs
[liquidation]: https://github.com/davidwoood/contracts/blob/216e0a83140f9fed7927d4db8c3997113a79bda4/packages/liquidation/src/liquidation.rs
[params]: https://github.com/davidwoood/contracts/tree/216e0a83140f9fed7927d4db8c3997113a79bda4/contracts/params
[oracle]: https://github.com/davidwoood/contracts/tree/216e0a83140f9fed7927d4db8c3997113a79bda4/contracts/oracle

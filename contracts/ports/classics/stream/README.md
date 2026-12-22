# Linear payment streams

A payment stream releases part of a deposit over time. The recipient can withdraw what has accrued without waiting for the full payment to come due. This contract holds the entire deposit from the start.

[Run the stream](https://cwscript.com/simulate/?scenario=linear-stream) · [CWScript](src/Stream.cws) · [Messages](scenario.json)

## Accrued and available amounts

The sender deposits 100,000,000 uwork for seven days. After one day the recipient has earned 14,285,714. The first request for the full deposit fails. [Compare it with a request for 10,000,000](https://cwscript.com/simulate/?scenario=linear-stream&block=2&compare=1&a.amount=100000000&p.amount=10000000). The smaller withdrawal succeeds and leaves 4,285,714 available.

Two days into the stream the recipient has earned 28,571,428 in total. The next payment covers only the unpaid portion. Either way, the recipient has received exactly 28,571,428 after that payment. Rounding the accrued total down at each observation leaves the last few units for the final payment.

The `vested` query reports the accrued total. The `distributable` query subtracts earlier payments and returns zero if the requested time precedes enough earnings to cover them. Anyone can call `distribute`, but the destination is fixed. A second withdrawal at the same instant fails if nothing remains.

## Vesting schedule

The [upstream tests](https://github.com/DA0-DA0/dao-contracts/blob/92c44e593e6a0677a437e028514ce207efbd4d66/contracts/external/cw-vesting/src/suite_tests/tests.rs) cover excessive requests, empty withdrawals and payments after the scheduled end. The [comparison](../tests/compare.rs) uses the native `saturating_linear` schedule with no owner. The stream ends at the full deposit. The port omits cancellation, staking, CW20 funding and piecewise schedules. It accepts the title, description and unbonding duration for message compatibility without storing them.

Adapted December 22, 2026 from [cw-vesting 2.7.1](https://github.com/DA0-DA0/dao-contracts/tree/92c44e593e6a0677a437e028514ce207efbd4d66/contracts/external/cw-vesting). The package credits Jake Hartnell, ekez and blue-note. Copyright 2022 DAO DAO. [BSD-3-Clause](LICENSE)

# Historical Terra Classic treasury queries

This read-only example follows [the original deduction function](https://github.com/classic-terra/cosmwasm-contracts/blob/b36a37ced54346084c46eea6049bdaef10098f43/contracts/send-to-burn-address/src/contract.rs) with the [terra-cosmwasm 2.2.0 query schema](https://docs.rs/crate/terra-cosmwasm/2.2.0/source/src/query.rs). It subtracts the lesser of the cap and the amount divided by one plus the rate, rounded down. For an amount of 110 and a rate of 0.1, the quotient is 100. A cap of 30 leaves 80.

The tests supply mock rates and caps. This reproduces one historical calculation and makes no claim about current chain rules.

# Mirror synthetic asset mint

A synthetic asset is a token whose value tracks a reference asset. The person issuing the token deposits collateral to cover the debt. This example fixes both prices at one so you can follow the collateral calculation without a price feed.

[Run the mint](https://cwscript.com/simulate/?scenario=mirror-mint) · [CWScript](src/SyntheticMint.cws) · [Messages](scenario.json)

## Collateral ratio

The collateral ratio divides the value of the deposit by the value of the tokens issued. Mirror's [`open_position` test](https://github.com/Mirror-Protocol/mirror-contracts/blob/56cc6946b9457293ede6aa0feb296ee1d16f6974/contracts/mirror_mint/src/testing/positions_test.rs) sets the minimum to 1.5. With 1,000,000 uusd attached, the request at 1.4 fails. At 1.5 the mint issues 666,666 units, rounding down.

The first successful position has ID `"1"`. Select [step 4](https://cwscript.com/simulate/?scenario=mirror-mint&block=4) to compare the token balance with the debt recorded under that ID. The [replay test](../tests/replay.ts) checks the entire position response. The JSON uses decimal strings for 128-bit integers. The port derives a string storage key from the numeric ID.

## Repayment and withdrawal

The borrower sends the synthetic tokens back through the CW20 token contract with a `{"burn":{"position_idx":"1"}}` message encoded in base64. Only that contract can report receipt. Burning reduces the debt. Once the borrower withdraws the last of the collateral, the position disappears and its debt query has no result.

The port supports one token and one native collateral denomination. It keeps Mirror's reciprocal calculation for opening a position. The simulation adds a zero-fee repayment and withdrawal path. It omits external price queries, asset registration, short positions, liquidation and Terra taxes. It cannot model price risk.

Adapted December 22, 2026 from [mirror-mint 2.2.0](https://github.com/Mirror-Protocol/mirror-contracts/tree/56cc6946b9457293ede6aa0feb296ee1d16f6974/contracts/mirror_mint). The package credits Terraform Labs, PTE. Copyright 2020 Mirror Protocol. [Apache-2.0](LICENSE) · [Notice](NOTICE)

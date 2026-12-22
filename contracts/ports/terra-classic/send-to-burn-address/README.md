# Terra Classic burn account sender

The [sender](src/ClassicSender.cws) forwards part of every token balance it holds to a fixed Terra burn account. It reproduces the treasury queries and arithmetic in a 2022 contract. The example lets you see how a denomination's deduction cap changes the amount in a bank transfer.

**Use the local simulation.** Anyone can trigger the transfer. The release sends to the address in the original code. The calculation is historical and makes no prediction about current taxes or whether a transfer destroys tokens.

## Transfer and balance messages

The [CWFiddle session](fiddle.mjs) creates the sender with `{}` and funds it with 110 `uaaa` and 111 `ubbb`. Send the original execution message once.

```json
{"send_to_burn_account":{}}
```

In the session, `{"received":{}}` reads the destination's simulated bank balances. This extra query is available only in CWFiddle. The [mock treasury](example/MockTreasury.cws) sets the rate to 10%.

| Token | Starting balance | Quotient rounded down | Cap | Amount received |
| --- | ---: | ---: | ---: | ---: |
| uaaa | 110 | 100 | 30 | 80 |
| ubbb | 111 | 100 | 1,000 | 11 |

The original divides the balance by one plus the rate and rounds down. It subtracts the smaller of that quotient and the cap from the starting balance. For `uaaa`, the cap limits the deduction to 30. For `ubbb`, the contract subtracts the whole quotient of 100. A second call starts with whatever remains.

[TaxPreview](example/TaxPreview.cws) is a separate read-only example. It imports the [historical treasury bindings](../../../../packages/compiler/bindings/terra-classic) and uses the inherited `deduct` query to calculate each deduction for an account. Its `deductions` query returns the amounts retained by the contract.

## Source and compatibility

The [original contract at `b36a37c`](https://github.com/classic-terra/cosmwasm-contracts/tree/b36a37ced54346084c46eea6049bdaef10098f43/contracts/send-to-burn-address) credits Yun Yeo in its manifest. This independent port retains the [Apache 2.0 license](LICENSE) and [copyright notices](NOTICE). It is unaudited and has no endorsement from Terra Classic.

The workspace lockfile pins cosmwasm-std 0.16.0 and terra-cosmwasm 2.2.0. The port targets **cosmwasm-std 1.5** and uses checked arithmetic. Overflow returns an error. The [2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) replace integer multiplication by a decimal with `mul_floor` and require valid Bech32 addresses for mock address validation.

## Run the comparison tests

From the repository root, use the workspace dependencies and [release prerequisites](../../../../docs/release.md) with cosmwasm-check 3.0.12. The script uses Bash, curl, tar and sha256sum.

```sh
bash contracts/ports/terra-classic/send-to-burn-address/verify.sh
```

The upstream package contains no tests. The [comparison](tests/sender.rs) invokes both Rust entry points with identical JSON and mock treasury replies. It compares the bank messages, including the empty transfer that both versions request on an empty account. A bank can reject an empty transfer.

The [interpreter test](tests/fiddle.mjs) checks the destination and remaining balances. The offline `columbus-5` check covers the release files. It cannot establish that a node still answers these historical treasury queries.

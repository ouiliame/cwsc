# Coreum.fun ticket issuance and redemption on TX

A ticket is a transferable token. The contract creates the token when the sale opens and issues tickets to buyers as they pay. A holder can later send tickets back for a refund. The contract asks the chain to burn those units, which removes them from the supply.

The [CWScript port](src/Tickets.cws) covers the ticket handlers in [Coreum.fun at `aaaf440`](https://github.com/Coreum-Labs/coreum_fun-contract/tree/aaaf4405a8aa797f49b163c3085b4945e361a910). Copyright 2025 wanesurf. The [Apache 2.0 license](LICENSE) and [notice](NOTICE) apply here. The [upstream notice](https://github.com/Coreum-Labs/coreum_fun-contract/blob/aaaf4405a8aa797f49b163c3085b4945e361a910/NOTICE) also includes the author's contact address, omitted here. This independent example is unaudited and has no endorsement from TX or Coreum.fun.

## Ticket messages

The [CWFiddle session](fiddle.mjs) starts after Alice has bought one ticket for 20 `ubbb`. As the owner, she has also opened redemption. The [mock token contract](example/MockToken.cws) uses one million `uaaa` from Alice's starting balance to represent one six-decimal ticket.

Send the following message as Alice with 1,000,000 `uaaa` attached. The ticket count is a string because the original contract uses a 128-bit integer.

```json
{"burn_tickets":{"number_of_tickets":"1"}}
```

The sale returns 20 `ubbb` to Alice. The mock holds the returned `uaaa` and records a supply of zero. The session adds `mock_supply` and `payment_balance` so you can inspect both amounts before and after the call.

The release uses the denomination created by TX. With the symbol `TICKET`, that name starts with `uticket-` and ends with the issuing contract's address.

| Message | Behavior |
| --- | --- |
| Instantiate | Accept `ticket_token_symbol`, `core_denom`, `validator_address`, `total_tickets`, `ticket_price` and `max_tickets_per_user`. Create a token with an initial supply of zero. |
| `buy_ticket` | Take `number_of_tickets` and the payment in the configured denomination. Check the supply limit and the buyer's current holdings before minting. |
| `update_draw_state` | The owner can set `new_state` to an upstream draw state, including `UndelegationCompletedTokensCanBeBurned`. |
| `set_undelegation_timestamp` | While the state is `WinnerSelectedUndelegationInProcess`, the owner can set the release time in Unix seconds. |
| `burn_tickets` | Require the corresponding token units and refund the price of the requested tickets. |
| `get_current_state`, `get_number_of_tickets_sold`, `get_total_tickets_burned` | Read the phase and release time, sale counts or burn count. Each takes an empty object. |
| `get_user_number_of_tickets` | Read the current balance for `address` in whole tickets. |

As in the original, a payment can exceed the requested amount. The contract keeps the excess. The owner can open redemption directly. In the waiting phase, a missing timestamp also permits redemption. Use the simulation to examine these rules.

## TX fungible token bindings

The [TX protobuf definitions](https://github.com/tokenize-x/tx-chain/blob/5485127561bcf0ea1a5c90aee2cc6854f7ab18c6/proto/coreum/asset/ft/v1/tx.proto) still use the package name `coreum.asset.ft.v1`. The [bindings](bindings/src/lib.cws) encode the chain's token messages. The coin goes in field 2 of `MsgMint` and field 3 of `MsgBurn`.

[RetireUnits](example/RetireUnits.cws) uses the same binding independently of the ticket sale. It accepts units of one burnable token with `{"retire":{}}` and records the cumulative amount per sender. A query such as `{"retired":{"address":"alice"}}` reads that amount. Burning requires the corresponding permission on the token.

## CosmWasm version and port differences

The port targets **cosmwasm-std 1.5**. The original uses 2.2.2. The [2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe the move from Stargate messages to `Any`. This port sends the same message type and protobuf bytes through the 1.5 Stargate interface.

- The port holds payments for refunds. It accepts the validator address for message compatibility and omits staking, winner selection and rewards. The owner controls the redemption phase.
- The contract reads holdings from the bank. It omits the participant index, claim history and the upstream contract's other administrative operations. It uses fresh storage and checked arithmetic. Error text can differ.

## Run the comparison tests

From the repository root, use the workspace dependencies and [release prerequisites](../../../../docs/release.md) with cosmwasm-check 2.3.7. The script uses Bash, curl, tar and sha256sum.

```sh
bash contracts/ports/coreum/tickets/verify.sh
```

The [test harness](tests/tickets.rs) adapts the ticket cases from [the original suite](https://github.com/Coreum-Labs/coreum_fun-contract/blob/aaaf4405a8aa797f49b163c3085b4945e361a910/src/test.rs) to two native Rust entry points. Both receive the same JSON. The tests compare response attributes, token messages and refund amounts. A simulated ledger applies the decoded mint and burn amounts, including a sale to 500 buyers who each redeem one ticket.

The harness replaces CoreumTestApp and its prebuilt Wasm. It uses the owner controls to reach redemption and omits the validator and reward tests. The offline `coreum-mainnet-1` check covers the two release files. Only a chain execution could establish whether the host accepts those token operations.

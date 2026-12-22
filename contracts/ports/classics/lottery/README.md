# LoTerra lottery registration

A ticket book records which combinations belong to each player. The buyer can pay for someone else's tickets, so the contract counts players by the address receiving the tickets.

[Run registration](https://cwscript.com/simulate/?scenario=lottery-tickets) · [CWScript](src/TicketBook.cws) · [Messages](scenario.json)

## Ticket validation

Each ticket costs 1,000,000 ust and uses six lowercase hexadecimal digits. Three tickets followed by two more for the same player give that player five entries. Two gift tickets bring the total to seven tickets and two players.

The deadline includes the closing second in this whole-second simulation. The [gift purchase](https://cwscript.com/simulate/?scenario=lottery-tickets&block=5) arrives exactly at the deadline. A later purchase fails. The [comparison cases](../tests/compare.rs) reproduce the registration inputs from [LoTerra's tests](https://github.com/LoTerra/loterra-contract/blob/e0b7a86b670ec429c783e0beb16b5f144ff1d980/src/contract.rs), including invalid combinations and incorrect payments.

## Simulated draw

Only registration and the `count_player`, `count_ticket` and `combination` queries follow the original for draw 1. The initializer takes just the denomination and deadline. The port measures time in whole seconds, validates the recipient address and stores its own ticket counts.

**The referee chooses the winner.** This local extension has no randomness. The referee must select a sold combination. Each matching ticket earns an equal share of the pot, rounded down. Any remainder stays in the contract. A player can collect only once. The exercise omits the original randomness service, prize ranks, tax calculations and subsequent draws.

Adapted December 22, 2026 from [LoTerra 2.0.0](https://github.com/LoTerra/loterra-contract/tree/e0b7a86b670ec429c783e0beb16b5f144ff1d980) under its Apache option. Copyright 2020 0xantman. [Apache-2.0](LICENSE) · [Notice](NOTICE) with contact address omitted.

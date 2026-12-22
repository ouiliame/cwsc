# Juno participation tokens

Juno can report an account's voting power at an earlier block. This [contract](src/Participation.cws) uses that history to decide who can claim a token. An account qualifies if it had bonded stake at the chosen height. A larger stake still grants just one token.

The [binding package](bindings/src/lib.cws) describes Juno's [voting power queries](https://github.com/CosmosContracts/juno/blob/d3f0af4e0b5405f1b74c859bbdc6ca35a061b130/wasmbindings/query_plugin.go) and [token factory messages](https://github.com/CosmosContracts/juno/blob/d3f0af4e0b5405f1b74c859bbdc6ca35a061b130/wasmbindings/types/msg.go). The token factory is a chain module that lets the contract create its own denomination and issue tokens in it. The snapshot checks stake. It cannot establish that someone voted.

## Claim a mock token in CWFiddle

Open the generated `build/fiddle.html`. The [mock](host.ts) starts at block 42. At block 40 Alice had seven units of voting power and Bob had none. Run `claim` as Alice, then query `claimed`. A second attempt fails. Switch the sender to Bob and try again. The contract rejects his claim because his voting power was zero.

The mock accepts a request to mint one token for Alice. It does not credit a balance or charge a denomination creation fee. If the mint request fails, the contract rolls back the claim.

## Verify the Juno binding

From the repository root with the [release prerequisites](../../../../docs/release.md) and cosmwasm-check 3.0.10 installed, run `bun contracts/ports/juno/participation/verify.ts`. It checks the release against the offline `juno-1` profile, compares [Rust requests](wire.rs) with Juno's JSON fields and builds the local CWFiddle page. No transaction goes to Juno.

This example targets **cosmwasm-std 1.5**. [CosmWasm 2.0](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) requires Bech32 addresses in tests that validate them. The local examples use 1.5 mock addresses.

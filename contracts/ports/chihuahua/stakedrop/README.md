# Chihuahua staking rewards

A stakedrop distributes tokens to stakers over a range of blocks. This [example](src/Stakedrop.cws) lets the contract's administrator request a distribution and prevents a second distribution from overlapping it.

The [binding package](bindings/src/lib.cws) follows Chihuahua's [token factory message](https://github.com/ChihuahuaChain/chihuahua/blob/581df5a9cdac8e5cc24691711f3e62e82fd56e47/x/tokenfactory/bindings/types/msg.go) and [message handler](https://github.com/ChihuahuaChain/chihuahua/blob/581df5a9cdac8e5cc24691711f3e62e82fd56e47/x/tokenfactory/bindings/message_plugin.go). The amount is a string. Both block heights must fit signed 64-bit integers.

## Schedule a mock distribution

In the generated `build/fiddle.html`, run `schedule` as Alice. The [mock host](host.ts) accepts 800 units of `factory/contract0/ink` from block 13000 to 13080. Query `last_end` to see 13080. Reset and change the amount to 801. The mock rejects the request and the query returns zero.

The mock does not create the denomination, check token balances or distribute rewards. The contract would need the appropriate funds and permissions on a network.

## Verify the custom message

The target is **cosmwasm-std 1.5**. From the repository root with the [release prerequisites](../../../../docs/release.md) and cosmwasm-check 3.0.12 installed, run `bun contracts/ports/chihuahua/stakedrop/verify.ts`. The script checks the release against the offline Chihuahua profile, tests the [serialized Rust message](wire.rs) and builds both Chihuahua CWFiddle pages. The [prediction example](../prediction) describes the 2.x API differences.

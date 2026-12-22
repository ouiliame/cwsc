# Cosmos Hub share tokenization

The Cosmos Hub liquid staking module can issue tokens representing stake delegated to a validator. A delegator can disable that operation for its own address. This [CWScript example](src/StakeLock.cws) shows how a controller asks a contract to disable tokenization of the contract's own stake.

The [local binding package](bindings/src/lib.cws) encodes the contract address in field 1 of Gaia's [MsgDisableTokenizeShares](https://github.com/cosmos/gaia/blob/eaf5e0987bf9aeae0e602d3833e4fd47615acb1a/proto/gaia/liquid/v1beta1/tx.proto). The controller cannot supply another account's address. The example does not delegate funds or implement re-enabling.

## Mock message in CWFiddle

Open the generated `build/fiddle.html`. Run `disable_tokenization` as Alice, then query `requested`. A value of `true` means the [mock](mock.ts) accepted the encoded request. The mock has no staking balances.

Change the type URL in the editor to `/bad.liquid.v1beta1.MsgDisableTokenizeShares` and restart with edits. Run the same two handlers. The mock rejects the unknown route and the failed call restores `requested` to `false`.

## Verify the message bytes

From the repository root with the [release prerequisites](../../../../docs/release.md) and cosmwasm-check 2.3.7 installed, run `bun contracts/ports/cosmoshub/stake-lock/verify.ts`. This builds the release, checks the `cosmoshub-4` comparison profile and compares the [Rust message](wire.rs) with the protobuf bytes expected by the mock. It also builds the two local CWFiddle pages. The offline checker cannot verify whether a validator accepts that message route.

The target is **cosmwasm-std 1.5**. The [2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) replace the 1.5 Stargate message with `CosmosMsg::Any`.

# XION platform transfers

The XION platform module can deduct a platform fee from a payment and enforce a minimum amount per denomination. This [contract](src/PlatformSend.cws) forwards the attached funds to a fixed recipient through that module. The `submitted` query counts the gross amount requested, which can exceed the amount the recipient gets.

The local [typed binding](bindings/src/lib.cws) encodes the contract as the signer of [xion.v1.MsgSend](https://github.com/burnt-labs/xion/blob/a67c69b6714c3444313b3f89b18c8150e762eef6/proto/xion/v1/tx.proto). The [platform handler](https://github.com/burnt-labs/xion/blob/a67c69b6714c3444313b3f89b18c8150e762eef6/x/xion/keeper/msg_server.go) determines the fee. The contract uses the **cosmwasm-std 1.5** Stargate message. The [2.0 migration](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) uses `CosmosMsg::Any` instead.

## Mock payment in CWFiddle

Open the generated `build/fiddle.html`. Run `forward` as Alice and query `submitted`. The [mock](host.ts) accepts the encoded request for 250 units of the test denomination `uaaa`. Change the attached amount to 251 and run it again. The mock rejects this request, so `submitted` stays at 250. The mock neither calculates fees nor pays Bob.

## Verify the platform message

With the [release prerequisites](../../../../docs/release.md) and cosmwasm-check 3.0.12 installed, run `bun contracts/ports/xion/platform-send/verify.ts` from the repository root. It checks the release against the offline XION comparison profile, verifies the [protobuf fields](wire.rs) in Rust and builds both local CWFiddle pages.

# MANTRA DEX fee collector

The MANTRA DEX pools and farms send fees to a collection address. The [fee collector](src/FeeCollector.cws) records who owns that address. The owner can nominate a successor or permanently give up ownership. This version has no withdrawal handler. Sending funds with an ownership update rejects the update.

## Ownership transfer

The account that creates an instance with `{}` becomes its owner. In the [local CWFiddle session](tests/fiddle.mjs), that account is Alice. To nominate Bob, send this message as Alice.

```json
{"update_ownership":{"transfer_ownership":{"new_owner":"bob","expiry":null}}}
```

A query with `{"ownership":{}}` still returns Alice as `owner`. Bob appears under `pending_owner`. He becomes the owner only after he sends `{"update_ownership":"accept_ownership"}`. In CWFiddle, switch the sender to Bob and set the value of `args` to the string `"accept_ownership"`.

A pending transfer can expire. For example, `{"at_height":25}` allows acceptance through block 24. The owner can replace an offer. Sending `{"update_ownership":"renounce_ownership"}` instead clears the owner and any pending offer permanently.

## Local verification

Start at the workspace root with the [development tools](../../../../CONTRIBUTING.md), the Rust Wasm target and [cosmwasm-check 3.0.12](../../../../docs/release.md).

```sh
bash contracts/ports/mantra/fee-collector/verify.sh
```

The script verifies the pinned archive and runs the [upstream transfer test](https://github.com/MANTRA-Chain/mantra-dex/blob/1698174796bbc09901dae7cc1848d1b9561f2253/contracts/fee-collector/tests/integration.rs) on both contracts. The port uses the 1.5 test host with the same Bech32 address strings and message constructors. The [additional tests](tests/compare.rs) compare query bytes and transaction attributes, including a rejected payment and acceptance at the expiration height.

The release checks use the [MANTRA capability list](https://github.com/MANTRA-Chain/mantrachain/blob/43387ac141f96deec73f9104b832757f991375df/app/wasm.go#L12-L26) offline. Open `build/fiddle.html` in this directory to run the transfer and the [token factory hook](../transfer-limit) locally.

## Source and differences

Javier C is the author listed in the [contract manifest](https://github.com/MANTRA-Chain/mantra-dex/blob/1698174796bbc09901dae7cc1848d1b9561f2253/contracts/fee-collector/Cargo.toml). This independent port of [fee-collector 1.0.0](https://github.com/MANTRA-Chain/mantra-dex/tree/1698174796bbc09901dae7cc1848d1b9561f2253/contracts/fee-collector) retains the [Mozilla Public License 2.0 and White Whale and MANTRA Chain notices](LICENSE).

CWScript targets **cosmwasm-std 1.5**. Upstream locks 2.2.2. CosmWasm 2.0 added payloads to submessages and replies. It also removed direct equality checks between an `Addr` and a string literal. The [migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) cover those API changes. The port implements the ownership actions in CWScript and returns different error text.

The [published schema](https://github.com/MANTRA-Chain/mantra-dex/blob/1698174796bbc09901dae7cc1848d1b9561f2253/contracts/fee-collector/schema/fee-collector.json) defines an empty enum for migration. No JSON value reaches the original Rust version check. CWScript requires at least one enum variant. The port accepts `{}` at the decoding step, checks the CW2 contract name and rejects migration without changing the version. Neither contract can complete a migration through this interface.

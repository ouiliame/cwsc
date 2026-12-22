# Timestamped storage on Babylon Genesis

[TimestampStorage](src/TimestampStorage.cws) records bytes along with the latest Bitcoin block header Babylon knows about. Later, anyone with the digest can look up the record and check whether Babylon has finalized the epoch in which it was saved. An epoch is a group of Babylon blocks.

The contract stores the full input and includes it in the transaction attributes. Use public sample data. The Bitcoin timestamp comes from the header available at the time of the write. It gives no exact time for the write itself.

## Save and retrieve a record

In the [local CWFiddle session](tests/fiddle.mjs), select **Timestamped storage**. The mock host reports Bitcoin height 840000 and Babylon epoch 4. Save the five bytes shown here.

```json
{"save_data":{"data":"0102030405"}}
```

The key is the lowercase hexadecimal SHA-256 digest of the decoded bytes. A second save of the same bytes fails, even when the spelling uses different letter case. The query takes the digest as a string.

```json
{"query_data":{"data_hash":"74f81fe167d99b4cb41d6d0ccda82278caee9f3e2f25d5e5a3936ff3dcec60d0"}}
```

The result includes `"latest_finalized_epoch":"3"` and `"finalized":false`. Run `mock/finalize_epoch_4`, then repeat `query/query_data`. The same record now returns true. Only the mock host’s checkpoint changed. If the finality query fails, the contract uses zero as the latest finalized epoch. A zero can therefore also indicate a failed lookup.

## Local verification

From the workspace root, use the [development tools](../../../../CONTRIBUTING.md), the Rust Wasm target and [cosmwasm-check 2.3.7](../../../../docs/release.md).

```sh
bash contracts/ports/babylon/storage/verify.sh
```

Open the generated `build/fiddle.html` in this directory to try both the storage contract and the [checkpoint query](../checkpoint). The host supplies mock responses for Bitcoin headers and Babylon epochs. The tests run without a chain connection.

The [comparison](tests/compare.rs) checks raw storage entries, transaction attributes and response bytes against the pinned Rust contract. Its own [unit-test module](https://github.com/babylonlabs-io/storage-contract/blob/98af2c055bd907df94e5896ab63accd15eecdd26/src/contract.rs#L98-L99) is empty. The five-byte case adapts [Babylon’s Test5Wasm](https://github.com/babylonlabs-io/babylon/blob/19407c913cf6bc95d5b47b5d633fe33b566eb413/test/e2e/btc_timestamping_e2e_test.go#L164-L188) to the pinned contract’s `query_data` name and nested response. Further cases cover the finalization boundary, a failed host query and invalid data.

Both release files pass the public checker with [Babylon’s capability list](https://github.com/babylonlabs-io/babylon/blob/19407c913cf6bc95d5b47b5d633fe33b566eb413/app/keepers/keepers.go#L112-L127). The chain pins a [different VM build](https://github.com/babylonlabs-io/babylon/blob/19407c913cf6bc95d5b47b5d633fe33b566eb413/go.mod). The compiler also omits the Rust binding’s `requires_babylon` export. The contract still needs Babylon’s custom queries at runtime.

## Source and differences

Konrad Staniec and Mauro Lacy are credited in the [storage contract manifest](https://github.com/babylonlabs-io/storage-contract/blob/98af2c055bd907df94e5896ab63accd15eecdd26/Cargo.toml). This independent port adapts [storage-contract 0.2.0](https://github.com/babylonlabs-io/storage-contract/tree/98af2c055bd907df94e5896ab63accd15eecdd26) and a subset of [babylon-bindings 0.2.0](https://github.com/babylonlabs-io/bindings/tree/1d38d4e5ab51a8f31db68521b76c0efca52f3cb0/packages/bindings) under [Apache-2.0](LICENSE). See the [upstream notice](NOTICE).

The original locks cosmwasm-std 2.2.2. CWScript targets **cosmwasm-std 1.5**. Version 2.0 added payloads to submessages and replies. It also removed direct equality checks between an `Addr` and a string literal, as described in the [migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200). The port uses a wider signed integer for the header version. Malformed hex and missing keys can produce different error text.

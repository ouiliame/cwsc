# Babylon block finality

[Checkpoint](src/Checkpoint.cws) checks whether a Babylon block lies within the range covered by the latest finalized epoch. It uses the [Babylon query types](../storage/bindings/src/lib.cws) to read the last block height in that epoch. Supply a Babylon height, even though the related [storage example](../storage) also records Bitcoin heights.

In the [mock CWFiddle session](../storage#local-verification), select **Block finality** and run the following query.

```json
{"status":{"height":30}}
```

The mock epoch ends at block 30, so the result is `{"height":30,"last_finalized_height":30,"finalized":true}`. Change the height to 31 to see `false`. Height zero and an unavailable checkpoint both return errors.

The [local tests](../storage/tests/compare.rs) exercise the generated Rust for **cosmwasm-std 1.5** against fixed responses. The [host query](https://github.com/babylonlabs-io/babylon/blob/19407c913cf6bc95d5b47b5d633fe33b566eb413/wasmbinding/bindings/query.go) supplies the checkpoint. The contract trusts that response.

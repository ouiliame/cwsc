# Testnet deployment records

Each completed run adds a JSON file named for its testnet. The file associates each contract address with its code ID, the SHA-256 of the uncompressed Wasm and the transaction that created the instance. Several contracts can share an instantiation transaction when a parent creates its children.

From the repository root, `node tools/testnet/verify.mjs` checks the public receipts and downloads the code again. It compares the digest with the one recorded at upload. The source revision appears in the transaction memo. Reproducing the build from that revision also requires the same compiler dependencies and Rust toolchain.

The verifier repeats the saved queries against current state. A later transaction can change the answer. A node may also prune old receipts, or the operator may reset the network. A missing receipt leaves the deployment unverified.

These examples are unaudited. All tokens on these testnets have no value.

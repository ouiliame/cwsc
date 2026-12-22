# Babylon timestamp queries

This example follows the [storage contract](https://github.com/babylonlabs-io/storage-contract/blob/98af2c055bd907df94e5896ab63accd15eecdd26/src/contract.rs) and [Babylon query types](https://github.com/babylonlabs-io/bindings/blob/v0.2.0/packages/bindings/src/query.rs). It records hexadecimal data by its SHA-256 digest. Two host queries supply the Bitcoin tip and epoch. A read compares the saved epoch to the latest finalized epoch, defaulting to zero when the latter query fails.

The test uses synthetic headers and mock chain responses. The contract relies on the host for Bitcoin data. It does not verify a header or prove finality independently.

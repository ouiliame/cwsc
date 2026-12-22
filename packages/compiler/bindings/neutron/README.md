# Neutron messages for CosmWasm 1.5

This package uses the [messages](https://docs.rs/crate/neutron-sdk/0.10.0/source/src/bindings/msg.rs) and [queries](https://docs.rs/crate/neutron-sdk/0.10.0/source/src/bindings/query.rs) in neutron-sdk 0.10.0. The operator can create a denomination or register and remove a key-value interchain query. The denomination query returns a record with a string field named `denom`.

The caller supplies remote storage keys as binary data. The host can deliver a [key-value callback](https://docs.rs/crate/neutron-sdk/0.10.0/source/src/sudo/msg.rs) through the sudo entry point. The contract records the latest query ID. A consumer that needs the remote value must still retrieve and interpret the result.

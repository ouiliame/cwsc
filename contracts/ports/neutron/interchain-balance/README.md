# Neutron interchain balance query

Neutron lets a contract request updates to an account balance on another chain. A registration tells Neutron which account and tokens to track. The contract can then use the registration ID to read the latest result without asking the remote chain on each call.

[BalanceQuery](src/BalanceQuery.cws) ports the bank balance operations from [neutron-sdk at `82b2e86`](https://github.com/neutron-org/neutron-sdk/tree/82b2e86786618a35bcc7678670dbc4bfc7c95bc6/contracts/neutron_interchain_queries). The upstream manifest credits pr0n00gler. Copyright Neutron. See the [original notice](NOTICE) and [Apache 2.0 license](LICENSE). This independent example is unaudited and has no endorsement from Neutron.

## Registration and balance messages

Create an instance with `{}`. The [CWFiddle session](fiddle.mjs) sends this registration against a [mock](example/MockNeutron.cws) with a fixed account. The update period is measured in Neutron blocks.

```json
{
  "register_balances_query": {
    "connection_id": "connection",
    "update_period": 10,
    "addr": "osmo1yz54ncxj9csp7un3xled03q6thrrhy9cztkfzs",
    "denoms": ["uosmo"]
  }
}
```

The mock assigns ID 1. Send `{"balance":{"query_id":1}}` to see the recorded amount. The height is the local block where Neutron received the result. It can differ from the remote block where the balance was read.

```json
{
  "balances": { "coins": [{ "denom": "uosmo", "amount": "8278104" }] },
  "last_submitted_local_height": 987
}
```

Change the ID to 2. The lookup fails because this instance has no second registration. You can still read ID 1. The mock uses the SDK's single-token fixture. The Rust tests also cover two tokens.

## Callback isolation

The port asks for a reply to the registration and saves the expected bank keys under the returned ID. A bank key identifies an account and denomination in the remote chain's storage. When Neutron calls the privileged `sudo` entry point, the contract checks that ID and reads its result before recording the submission height. A call from an ordinary account cannot invoke `sudo`.

[ReportMonitor](example/ReportMonitor.cws) extends the [Neutron bindings](../../../../packages/compiler/bindings/neutron) with a separate record of delivery heights. The query `{"last_delivery":{"query_id":1}}` returns the local block when the callback ran, or zero if it has never run.

## CosmWasm version and port differences

The port targets **cosmwasm-std 1.5**. The upstream lockfile uses 3.0.2. The [2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe the move from Stargate messages to `Any` and the gRPC query interface for protobuf results.

- The [Rust adapter](neutron-balance/src/lib.rs) decodes the remote address and sends the gRPC query envelope through the 1.5 raw querier. The host must support those newer routes. Use the adapter for the release build.
- The upstream callback returns an empty response. The port records the height by ID and restricts reads to its own registrations. A missing value at a known bank key means zero. Unexpected keys or a different order cause an error.
- Only balance registration and lookup are included. The example omits registration removal, migrations and other SDK queries. Like the upstream example it permits any sender to request a registration. It has no policy for funding registration deposits.

## Run the comparison tests

From the repository root, use the workspace dependencies and [release prerequisites](../../../../docs/release.md) with cosmwasm-check 3.0.12. The script uses Bash, curl, tar, GNU sed and sha256sum.

```sh
bash contracts/ports/neutron/interchain-balance/verify.sh
```

The script verifies the SDK archive and the [neutron-std revision](https://github.com/neutron-org/neutron-std/tree/b0bb1c99eff87c24a14e55e67aa83079799310f1) from its lockfile. It runs the two upstream balance tests and [captures](tests/capture.rs) the original messages and encoded responses. The [1.5 tests](tests/balance.rs) compare the registration bytes and query results, then try a different callback ID and a changed bank key.

CWFiddle replaces the host with a local Wasm contract. The offline `neutron-1` profile checks both release files. Neither test establishes that a validator will accept the registration or that a relayer will deliver a result.

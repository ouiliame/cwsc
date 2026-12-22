# XION fee grant treasury

A fee grant lets a treasury pay transaction fees for another account. A separate authorization lets that account act on someone's behalf. The [treasury](src/Treasury.cws) checks the required authorizations before it offers to pay fees.

This independent port follows [Burnt Labs' treasury contract](https://github.com/burnt-labs/treasury-contract/tree/941f9040224a64440f20a2b30ec955d25fdfd977). Copyright (c) 2026 Burnt Labs. The [MIT license](LICENSE) applies. The example runs locally and has not undergone a security review.

**The Rust target is cosmwasm-std 1.5. The release needs a CosmWasm 2.0 or newer host with two permitted gRPC queries.** The [migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe how 2.0 introduced protobuf responses through gRPC and replaced outgoing Stargate messages with `CosmosMsg::Any`. The original contract uses both 2.x APIs.

## Administrator transfer in CWFiddle

Open the generated `build/fiddle.html`. Alice has proposed Bob as administrator. Run `revoke_allowance` as Bob. The contract refuses because Alice still holds the role. Run `accept_admin`, then repeat the revocation. The contract now sends a request to the mock fee grant module.

The [mock host](../platform-send/host.ts) recognizes one authorization for Alice and Bob and a basic allowance of 25 mock units. It checks the outgoing bytes against fixed examples. Its replies stay the same after a revocation. The editor skips URL and metadata validation.

## Treasury messages

| Caller | Execute messages |
| --- | --- |
| Current admin | `propose_admin`, `cancel_proposed_admin`, `update_grant_config`, `remove_grant_config`, `update_fee_config`, `update_params`, `revoke_allowance`, `withdraw`, `migrate` |
| Proposed admin | `accept_admin` |
| Account granting permission | `deploy_fee_grant` with its own address as `authz_granter` |

The [original JSON interface](https://github.com/burnt-labs/treasury-contract/blob/941f9040224a64440f20a2b30ec955d25fdfd977/src/msg.rs) includes `admin`, `pending_admin`, `params`, `fee_config`, `grant_config_by_type_url` and `grant_config_type_urls` queries. The extra `grant_config_page` query accepts an exclusive `start_after` cursor and a `limit` of up to 100. The original list and the authorization check still read every configuration.

An optional authorization may be absent. If present, it must match the configured type and bytes. When an allowance already exists, the treasury revokes it before issuing the replacement. As in the original, an error looking up an existing allowance counts as an empty response.

## Host adapter and differences

The [Rust adapter](adapter.rs) validates the two URLs and JSON metadata. It translates typed CWScript queries to the gRPC envelope via the 1.5 raw query API. XION's [public query list](https://github.com/burnt-labs/xion/blob/a67c69b6714c3444313b3f89b18c8150e762eef6/wasmbindings/stargate_whitelist.go) includes `Grants` and `Allowance`. Outgoing fee grants use 1.5 Stargate messages.

The adapter preserves the six [upstream allowance formats](https://github.com/burnt-labs/treasury-contract/blob/941f9040224a64440f20a2b30ec955d25fdfd977/src/grant/allowance.rs) and limits nesting to 16 levels. It uses a separate CW2 identity. Error text and some event attributes differ. The migration entry point performs no conversion of existing storage. The execute message for migration requires the treasury itself to be its chain-level migration admin.

## Comparison tests

The pinned revision has no upstream test cases. The [shared runner](parity.rs) executes the same inputs against both implementations with a mock query service. It compares requests, query results and emitted protobuf bytes after accounting for the different outer message names. It covers replacement and initial issuance for each allowance type, with and without an expiration.

Run these commands at the repository root with the [release prerequisites](../../../../docs/release.md) and cosmwasm-check 3.0.12 installed.

```sh
bun contracts/ports/xion/treasury/test.ts
bun contracts/ports/xion/treasury/build.ts
bun contracts/ports/xion/platform-send/fiddle.ts
```

The test verifies the source archive before extraction. The complete release is `build/xion-treasury/contract.wasm`. A plain compiler build omits the host adapter. The offline `xion-mainnet-1` profile uses public source as a comparison because the sampled network used a different build. A pass does not demonstrate network execution.

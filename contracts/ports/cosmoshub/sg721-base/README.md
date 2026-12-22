# SG721 collection for Cosmos Hub

SG721 records who owns each non-fungible token (NFT) in a collection. An owner can approve someone else to transfer one token. After the transfer, the new owner decides who can move it again.

This is an independent CWScript port of [SG721 Base 3.16.0](https://github.com/public-awesome/launchpad/tree/d1388140e33d36402fe30bc90f748f3eca2d3511/contracts/collections/sg721-base) from Stargaze Launchpad. The manifest credits Shane Vitarana. Copyright 2022 Public Awesome LLC. The port retains the [Apache 2.0 license](LICENSE). It targets **cosmwasm-std 1.5**. No network deployment or security review is claimed.

## Transfer an approved token in CWFiddle

Open the generated `build/fiddle.html` in a browser. The [local session](fiddle.json) starts with token 1 owned by Alice. Bob has permission to transfer it.

1. Run `transfer_nft` as Bob. The recipient is `admin`.
2. Select `query/all_nft_info` and run it. The owner is now `admin`, the approval list is empty and the token URI is still `ipfs://one`.
3. Repeat the transfer as Bob. The contract rejects it. Run `query/collection_info` to check that Alice is still the collection creator.

The interpreter runs the [CWScript source](src/Collection.cws) with a mock factory. It skips the host's contract registry and URL checks. The editor calls `freeze_collection_info` with empty arguments. A client sending a message to the release contract uses the JSON string `"freeze_collection_info"`.

## SG721 messages

The [original execute messages](https://github.com/public-awesome/launchpad/blob/d1388140e33d36402fe30bc90f748f3eca2d3511/packages/sg721/src/lib.rs) and [queries](https://github.com/public-awesome/launchpad/blob/d1388140e33d36402fe30bc90f748f3eca2d3511/contracts/collections/sg721-base/src/msg.rs) define the JSON interface. For example, Bob sends `{"transfer_nft":{"recipient":"admin","token_id":"1"}}`. The query `{"owner_of":{"token_id":"1"}}` returns `{"owner":"admin","approvals":[]}`.

| Operation | Execute messages | Queries |
| --- | --- | --- |
| Token ownership | `mint`, `transfer_nft`, `send_nft`, `burn` | `owner_of`, `nft_info`, `all_nft_info`, `num_tokens`, `tokens`, `all_tokens` |
| Permissions | `approve`, `revoke`, `approve_all`, `revoke_all` | `approval`, `approvals`, `all_operators` |
| Collection metadata | `update_collection_info`, `freeze_collection_info`, `update_start_trading_time` | `collection_info`, `contract_info` |
| Mint authority | `update_ownership` | `minter`, `ownership` |

A royalty records the creator's proposed share of a sale. Updating that share requires a full day since creation or the last change. When an existing share increases, the increase may be at most two percentage points and the result may be at most 10%. The upstream payout helper belongs to the caller. Transferring an NFT here sends no royalty payment.

## Differences from Launchpad

- The [entry adapter](adapter.rs) checks that a contract created the collection and parses image and external URLs. It converts selected events into response attributes. The [build](build.ts) changes the generated empty record for freezing into a unit variant so the original JSON string works.
- The collection uses a separate storage layout and CW2 version identifier. Create a fresh instance. The original upgrade routines cannot migrate an existing collection to this layout.
- Token queries use an explicit owner index. Operator queries collect keys before filtering expired entries, so memory use can grow with an owner's operator list. Pages default to 10 results and stop at 100.
- The unused `extension` execute message returns an error in place of an upstream panic. Some error strings and event attributes differ, including ownership expiry attributes.
- The original workspace enabled the 1.4 feature on cosmwasm-std 1.5. The port only uses the features in its generated manifest. Stargaze factory fees and its `ustars` denomination appear in the upstream tests only. The [Hub example](../stake-lock) uses a separate Gaia message.

## Build and verification

With the [workspace prerequisites](../../../../CONTRIBUTING.md) and [cosmwasm-check 2.3.7](../../../../docs/release.md) installed, run these commands from the repository root. The test fetches the pinned Launchpad archive and checks its digest before extracting it under the ignored build directory.

```sh
bun contracts/ports/cosmoshub/sg721-base/test.ts
bun contracts/ports/cosmoshub/sg721-base/build.ts
bun contracts/ports/cosmoshub/stake-lock/fiddle.ts
```

The test runs the [original 13 tests](https://github.com/public-awesome/launchpad/blob/d1388140e33d36402fe30bc90f748f3eca2d3511/test-suite/src/sg721_base/tests/integration_tests.rs), then runs the suite with [additional JSON cases](parity.rs) against each implementation. Five original tests concern payout calculations and one uses a separate updatable collection. The additional test checks permissions, pagination and rollback after an unsuccessful receiver call.

Use `build/hub-collection/contract.wasm` for the complete entry points. A plain compiler build produces only the inner contract. The offline `cosmoshub-4` check uses a public Gaia comparison profile because the sampled network release was binary-only. It cannot establish upload access or runtime behavior.

[CosmWasm 2.0](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) added payloads to submessages and replies. Tests that validate addresses now need Bech32 addresses. These examples retain the older 1.5 mock addresses.

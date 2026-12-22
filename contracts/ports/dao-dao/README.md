# DAO DAO membership and single-choice voting

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../../../packages/brand/lockup-cosmwasm.svg">
  <img src="../../../packages/brand/lockup-cosmwasm-light.svg" width="338" alt="CWScript targets CosmWasm 1.5">
</picture>

A decentralized autonomous organization (DAO) lets members decide how a shared account acts. In this example the account controls the member list. Members can vote to replace a member while another vote is still open. The earlier vote keeps its original membership and weights.

This is an independent, unaudited CWScript port of part of [DAO DAO v2.7.1](https://github.com/DA0-DA0/dao-contracts/tree/92c44e593e6a0677a437e028514ce207efbd4d66). It targets the older `cosmwasm-std` 1.5 API. The examples run locally. No network deployment or endorsement by DAO DAO or any chain is implied.

## Replay the vote in CWFiddle

1. Download [dao-dao.cwfiddle.json](dao-dao.cwfiddle.json). On GitHub, use **Download raw file**.
2. Open [CWFiddle](https://cwscript.com/studio/) in a new tab. Importing replaces the session in that tab. Use **Session** and then **Import JSON** to select the file.
3. On the **Workshop** chain, the pinned query shows the meeting day. Open **Explorer** and compare transactions 11 and 12. The meeting day changes from an empty value to Tuesday when Alice executes proposal 2.

The session runs the four source files in the interpreter. Alice starts with weight 2 and Bob with 1. A proposal passes when the yes votes account for more than half of the eligible weight after abstentions.

| Proposal | Eligible weight | Result |
| --- | ---: | --- |
| 1. Change membership | 3 | Alice votes yes. Bob executes the proposal, replacing Alice with Carol at weight 5. |
| 2. Set the meeting day | 3 | Carol cannot vote because the proposal opened before she joined. Alice votes yes and executes the proposal. The DAO records Tuesday. |
| 3. Move the meeting | 6 | Carol votes no. The proposal is rejected and Bob closes it at its deadline. |
| 4. Change two settings | 6 | Carol votes yes. The first action writes Monday, but the second tries to remove a missing setting. The whole batch rolls back. The proposal remains passed. |

The failed transactions in the history include Alice trying to update the member list directly. Only the core contract can do that. After the failed batch in proposal 4, the pinned query still returns `{"item":"Tuesday"}`. To compare all four results, select **Query**, choose `SingleChoice` at `contract3` and run `list_proposals` with both optional fields empty.

## Voting power at a block height

A block groups transactions at a particular height. CW4 is a contract interface for a list of members with voting weights. For an explicit height, the group reads the list as it stood at the start of that block. With the height omitted, the group reads the latest list, including changes made during the current block.

The first two proposals opened in block 101. The proposal module recorded the total weight at that height. When Alice voted on proposal 2 in block 102, the module looked up her weight at 101. You can repeat that lookup on the core.

```json
{"voting_power_at_height":{"address":"alice","height":101}}
```

The response is `{"power":"2","height":101}`. Change the height to 102 and the response becomes `{"power":"0","height":102}`. The power is a decimal string because the contract returns a 128-bit unsigned integer.

## Contract addresses and messages

Each instance has its own address and storage. The core creates the voting module and proposal module. The voting module creates the group and makes the core its administrator. A reply is a callback after a child contract runs. Each parent reads its child's address from the creation reply.

| Session address | Source | Responsibility |
| --- | --- | --- |
| `contract0` | [DaoCore](src/DaoCore.cws) | Checks who may submit an action batch and sends each message from the DAO account. |
| `contract1` | [GroupVoting](src/GroupVoting.cws) | Converts CW4 membership weights into voting power. |
| `contract2` | [MemberGroup](src/MemberGroup.cws) | Keeps the member list and its history. A missing member has no weight. A member with weight zero still appears on the list. |
| `contract3` | [SingleChoice](src/SingleChoice.cws) | Records proposals and ballots, decides the result and requests execution through the core. |

A proposal contains a list of CosmWasm messages. In a Wasm execute message, only the receiving contract's inner `msg` is base64-encoded. The [session generator](session.ts) builds the message from the readable `update_members` request. The proposal module marks a passed proposal as executed before it calls `execute_proposal_hook` on the core.

With `close_proposal_on_execution_failure` disabled, a failed batch restores the proposal to its prior state. With the option enabled, the module receives an error reply after the batch rolls back and records `execution_failed`. The [comparison tests](tests/comparison.rs) check both settings by funding a failed transfer and trying to execute the proposal again.

### Supported execute messages

| Contract | Messages |
| --- | --- |
| DaoCore | `execute_admin_msgs`, `execute_proposal_hook`, `pause`, `unpause`, `nominate_admin`, `accept_admin_nomination`, `withdraw_admin_nomination`, `update_config`, `set_item`, `remove_item` |
| GroupVoting | No execute messages |
| MemberGroup | `update_admin`, `update_members` |
| SingleChoice | `propose`, `vote`, `update_rationale`, `execute`, `close`, `update_config` |

### Supported queries

| Contract | Queries |
| --- | --- |
| DaoCore | `admin`, `admin_nomination`, `config`, `dao_u_r_i`, `dump_state`, `info`, `pause_info`, `initial_actions`, `get_item`, `list_items`, `voting_module`, `proposal_modules`, `active_proposal_modules`, `proposal_module_count`, `voting_power_at_height`, `total_power_at_height` |
| GroupVoting | `dao`, `group_contract`, `info`, `voting_power_at_height`, `total_power_at_height` |
| MemberGroup | `admin`, `member`, `total_weight`, `list_members` |
| SingleChoice | `dao`, `info`, `config`, `proposal_creation_policy`, `proposal_count`, `next_proposal_id`, `proposal`, `list_proposals`, `reverse_proposals`, `get_vote`, `list_votes` |

The core accepts `{"dao_u_r_i":{}}` and returns a field named `dao_uri`. The different spellings follow the [original JSON schema](https://github.com/DA0-DA0/dao-contracts/blob/92c44e593e6a0677a437e028514ce207efbd4d66/contracts/dao-dao-core/schema/dao-dao-core.json).

## Differences from DAO DAO

- The core accepts one proposal module, which stays enabled. It omits module replacement, module creation callbacks, token lists and sub-DAOs. Both automatic token registration flags must be false. Module and group creation use ordinary instantiation and reject salts. Even an unused `Instantiate2` branch would require the host's `cosmwasm_1_2` capability.
- Anyone can submit a proposal directly. The proposer comes from the transaction sender. The port supports an initial vote, revoting, minimum voting periods and the absolute count, absolute percentage and quorum rules. It omits pre-proposal contracts, deposits, delegation, vetoes and notification hooks. Error replies can carry proposal IDs through 4,294,967,295.
- The voting module can create a group or use an existing CW4 group. For a new group, the port relies on the group contract to validate addresses and check for duplicates. The CWScript group omits membership hooks.
- The tests exercise Wasm calls and native bank transfers. The [interpreter](../../../packages/engine) supports a subset of CosmWasm messages. This port has no chain-specific bindings or Stargate support in the release builds.
- Contract version queries identify the CWScript implementations. Error text, events, internal reply IDs and storage layouts differ. Use fresh instances. There is no migration from deployed DAO DAO or CW4 contracts.

[CosmWasm 2.0](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) added a payload field to submessages and replies. Its mock API also requires valid Bech32 addresses in tests that validate addresses. This port uses the 1.5 reply ID and data fields, and its tests use 1.5 mock addresses.

## Run the comparison tests

From the repository root with the workspace dependencies installed, use Bun and Rust to generate fresh crates and run the tests. Cargo fetches the pinned DAO DAO revision on the first run.

```sh
export CARGO_TARGET_DIR="$PWD/.cache/target"
port=contracts/ports/dao-dao
bun run cwsc build "$port"
bun "$port/session.ts"
cargo test --locked --manifest-path "$port/Cargo.toml"
```

The session check replays the saved history and compares it with the current sources. After an intentional change, regenerate the file with `bun "$port/session.ts" --write` and rerun the comparison.

The native tests run the same JSON requests in separate `cw-multi-test` applications. One uses the original Rust contracts. A second uses the generated contracts with Rust `cw4-group` 1.1.2. The third uses all four generated contracts. The replay test compares the success of each transaction and the entire final proposal list with the interpreter. A separate test checks that the port rejects features outside its scope.

## Check the release Wasm

The [release build](../../../docs/release.md) requires the Rust `wasm32-unknown-unknown` target. With `cosmwasm-check` 1.5.11 on your path, run the following from the repository root.

```sh
export CARGO_TARGET_DIR="$PWD/.cache/target"
port=contracts/ports/dao-dao
bun run cwsc build --release "$port"
cosmwasm-check "$port"/build/*/contract.wasm
```

Expect four passes. The checker inspects the compiled files offline. It cannot establish a particular network's upload policy or the cost of executing a proposal.

## Sources and licenses

The DAO contracts and adapted test cases retain the [BSD 3-Clause license](LICENSE), copyright 2022 DAO DAO. The manifests credit ekez for [dao-dao-core](https://github.com/DA0-DA0/dao-contracts/tree/92c44e593e6a0677a437e028514ce207efbd4d66/contracts/dao-dao-core), [dao-proposal-single](https://github.com/DA0-DA0/dao-contracts/tree/92c44e593e6a0677a437e028514ce207efbd4d66/contracts/proposal/dao-proposal-single) and [dao-voting](https://github.com/DA0-DA0/dao-contracts/tree/92c44e593e6a0677a437e028514ce207efbd4d66/packages/dao-voting), and Callum Anderson for [dao-voting-cw4](https://github.com/DA0-DA0/dao-contracts/tree/92c44e593e6a0677a437e028514ce207efbd4d66/contracts/voting/dao-voting-cw4).

The modified group and its test cases derive from [cw4-group 1.1.2](https://github.com/CosmWasm/cw-plus/tree/d33824679d5b91ca0b4615a8dede7e0028947486/contracts/cw4-group), credited to Ethan Frey under the [Apache License 2.0](LICENSE-cw-plus). Include the applicable license texts with redistributed files. The CWFiddle session contains both.

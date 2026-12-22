# CWScript design records

These records let a reader check when a rule entered an implementation and which contracts depend on it. The decision date identifies the linked source evidence. A design can predate that revision. Each reconstruction was written on December 22, 2026. The discussion of costs is retrospective analysis. No historical vote or formal review is implied.

## Language and compiler decisions

- [Message declarations on handlers](0001-handlers.md)
- [Interface signatures without storage](0002-interfaces.md)
- [Rust source generation](0003-rust.md)
- [Context variables and sender identity](0004-context.md)
- [Optional parameters and default values](0005-optional.md)
- [CosmWasm 1.5 target](0006-target.md)
- [Type parameter prefix](0007-type-parameters.md)
- [Tuple declarations and type arguments](0008-tuples.md)
- [Message and enum variant tokens](0009-variants.md)
- [Outgoing messages in the contract response](0010-response.md)
- [Self-addressed execute messages](0011-self-call.md)
- [Reply handlers and numeric IDs](0012-replies.md)
- [Fallible functions and error propagation](0013-errors.md)
- [Incomplete Rust output diagnostics](0014-incomplete.md)
- [Single contract inheritance](0015-composition.md)
- [Storage defaults and decoding errors](0016-absence.md)
- [Storage keys across migrations](0017-storage-keys.md)

## Propose a language change

Copy the [record template](template.md) into a new file named with the next free four-digit number and a descriptive slug. Open a pull request with the status **Proposed**. Describe one decision. Include the smallest contract that distinguishes the proposed behavior from the existing rule.

Anyone can comment with a counterexample. For changes to storage or public messages, include the old bytes or JSON and show how an existing client or instance fares. For changes to the generator, compare the Rust and run a test through the affected entry point.

William Chen maintains CWScript and decides whether to accept the proposal. Link his recorded decision and date before marking the record **Accepted** or **Declined**. Acceptance describes intent. Add the implementation revision and passing test separately. A later proposal can mark an older decision **Superseded** by linking both records. Preserve the original dates.

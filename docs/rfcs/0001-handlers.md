## Message declarations on handlers

Record 0001 · Decision in source [2021-12-05](https://github.com/Terran-One/.CWScript-old/blob/7d1fee703d9b3a3dafe727c45336bb903525f7f0/cwscript/test_contract.cws) · Written 2026-12-22 · Reconstructed

The parameters of a public handler define the input a client sends. In the early Counter, the declaration for reset also contained the rule that checked the owner. A tool could find both by following one declaration.

A separate message type would let an author rename a private implementation without touching the public name. Here a change from `#reset` to `#clear` changes the JSON clients need to send. Moving the calculation into a private helper preserves the public name.

**Contract check.** Compare the reset body with the `Reset` variant in the [generated Counter](https://github.com/ouiliame/cwsc/blob/HEAD/packages/compiler/tests/golden/lib.rs.snap). A private helper should contribute no variant. The [2021 specification](https://github.com/Terran-One/.CWScript-old/blob/ee9e601464512408fcaccae5c79b27d87531ba9a/spec.md) describes the mapping to Rust.

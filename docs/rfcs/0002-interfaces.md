## Interface signatures without storage

Record 0002 · Decision in source [2021-12-11](https://github.com/Terran-One/.CWScript-old/commit/3cf5b54ef24095f4204c0ea9aaf6f65cfc5020bc) · Written 2026-12-22 · Reconstructed

An interface describes the messages another program can send. The early CW20 interface could specify a balance query without choosing how a token kept balances.

Sharing a base contract would also share its representation. With an interface, two token contracts can answer the same request from different storage layouts. Agreement on the result type alone cannot establish that both count frozen tokens the same way.

**Contract check.** Change a required parameter name in the [interface example](https://github.com/ouiliame/cwsc/blob/HEAD/contracts/examples/lang-features/src/Interfaces.cws). The current compiler rejects the mismatch. The early declaration establishes the design, while [composition tests](https://github.com/ouiliame/cwsc/blob/HEAD/packages/compiler/tests/composition.test.ts) establish enforcement.

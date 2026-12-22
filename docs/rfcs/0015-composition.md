## Single contract inheritance

Record 0015 · Decision in source [2026-12-22](https://github.com/ouiliame/cwsc/commit/beedd4abb27eaf9ef33dfa41a95f91a3f73c3c83) · Written 2026-12-22 · Reconstructed

The compiler merges a single line of contract ancestors, oldest first. A child override takes the existing slot. Inherited code calls the child’s replacement helper. The result is one instance with one storage layout.

Multiple concrete parents would need a precedence rule for a shared field or initializer. The single parent rule avoids that conflict, but a replacement initializer must still set every field that inherited handlers expect.

**Contract check.** Change the child’s step in the [inheritance fixture](https://github.com/ouiliame/cwsc/blob/HEAD/contracts/examples/lang-features/src/Inheritance.cws) and exercise a parent handler. Check the [override rules](https://github.com/ouiliame/cwsc/blob/HEAD/docs/inheritance.md) before changing the storage type.

# CWScript lint rules

2026-12-22 · `cwsc lint` · cosmwasm-std 1.5

A comparison can compile even when the handler throws away its result. The linter identifies that mistake at the comparison and points to a guard that can reject the call.

```sh
cwsc lint contracts/examples/counter
cwsc lint --json contracts/examples/lang-features/src/Utilities.cws
cwsc lint --explain unchecked-address
```

The second command reports the deliberate use of `Addr.unchecked` in the address example. The last command prints the rule page from the CLI bundle, including the corrected code. It works offline.

## Rules

| Rule | What the linter checks |
| --- | --- |
| [discarded-comparison](rules/discarded-comparison.md) | A comparison statement ends with a semicolon and drops the Boolean result. |
| [unchecked-address](rules/unchecked-address.md) | A direct call to `Addr.unchecked` skips validation. |
| [unbounded-scan](rules/unbounded-scan.md) | A storage scan omits its limit or passes `None`. |
| [zero-divisor](rules/zero-divisor.md) | A division or remainder uses a literal zero divisor. |

## Diagnostics

The CLI accepts the same paths as [the formatter](../fmt/README.md). A single `-` reads a source from standard input. A clean run exits with status 0. Findings and malformed input exit with status 1.

The JSON output is an array with a file, a 1-based line and column, severity and message. A lint warning also has a rule code. [VS Code](../../editors/vscode/README.md) includes those codes in the Problems panel. Warnings leave the Rust preview available.

The linter checks syntax trees one file at a time. It cannot tell whether the caller validated an address earlier or whether an application limits a collection's size elsewhere. Project imports and type diagnostics belong to `cwsc check`. The [rule tests](tests/rules.test.ts) pair each finding with code that avoids it.

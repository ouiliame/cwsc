## Message and enum variant tokens

Record 0009 · Decision in source [2023-12-15](https://github.com/ouiliame/cwsc/commit/8b28e4cd62f5084ecf9b0ca7223f01d4c346b6fa) · Written 2026-12-22 · Reconstructed

The lexer reads `#reset` as one name. An enum member such as `Rule.#Majority` selects one possible value, just as `#reset` selects one possible request. Earlier grammars could read the hash and name separately.

A separate token for the prefix would allow more whitespace. A single token gives tools a source range for the entire name. The lexer can distinguish ordinary fields such as `.sender` from a message choice before the type is known.

**Contract check.** Remove the prefix in `exec #reset() {}`. The [diagnostic tests](https://github.com/ouiliame/cwsc/blob/HEAD/packages/compiler/tests/diagnostics.test.ts) cover the repair. This date refers to the token classes in this compiler. Hashes appeared earlier in the [execution guide](https://github.com/ouiliame/cwscript-docs/blob/fd3901cfe43f69d3ce6de495d215905d4fb01b15/docs/lang/execute.mdx).

## Type parameter prefix

Record 0007 · Decision in source [2023-11-26](https://github.com/ouiliame/cwsc/commit/722573db5ad55b47eda8c49eedb65bb537dd0305) · Written 2026-12-22 · Reconstructed

The grammar uses `%T` for a type parameter. A reader of `fn id[%T](x: %T)` can recognize a use of the parameter away from its declaration. Earlier [function examples](https://github.com/ouiliame/cwscript-docs/blob/fd3901cfe43f69d3ce6de495d215905d4fb01b15/docs/lang/functions.mdx) used angle brackets and an unmarked name.

An ordinary name would need a lookup to distinguish the parameter from a declared type. The prefix costs a lexical ambiguity because the same character also denotes remainder.

**Contract check.** Compare the tokens in `a % b` with `a%b`. In the second form the [lexer](https://github.com/ouiliame/cwsc/blob/HEAD/packages/compiler/grammar/CWScriptLexer.g4) can read `%b` as a name. Use spaces around the operator.

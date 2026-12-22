## Context variables and sender identity

Record 0004 · Decision in source [2023-11-20](https://github.com/ouiliame/cwsc/commit/74f0dd91ffc04e3ddf2a6f5ed6a03d3bbdc803da) · Written 2026-12-22 · Reconstructed

The Counter in this repository separates caller arguments from context names such as `$info` and `$state`. The host supplies the immediate sender. Saved fields belong to the instance. A parameter named `owner` can therefore coexist with `$state.owner`.

Passing all context fields explicitly would expose the dependencies of every helper at the call site. Short names save repetition, but a reader has to know which entry point supplies which fields. A query has no sender.

**Contract check.** Try reading `$info.sender` in a query. The [static analysis pass](https://github.com/ouiliame/cwsc/blob/HEAD/packages/compiler/src/semantics/static-analysis-visitor.ts) now diagnoses that reference. The [earlier context guide](https://github.com/ouiliame/cwscript-docs/blob/fd3901cfe43f69d3ce6de495d215905d4fb01b15/docs/lang/context-vars.mdx) also describes the distinction.

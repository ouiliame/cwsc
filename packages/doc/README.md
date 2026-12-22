# Contract reference pages

2026-12-22 · `cwsc doc` · cosmwasm-std 1.5

A doc comment belongs to the declaration that follows it. The generator includes handler signatures and documented parameters on the same page. It leaves implementation bodies out of the reference.

```cws
/** The meter records a count for each account. */
contract Meter {
  state { counts[Addr]: U32 }

  /// Returns zero for a new account.
  query #count(
    /// The account whose count to read.
    account: Addr
  ) -> U32 {
    return $state.counts[account] ?? 0;
  }
}
```

A single line uses `///`. A longer paragraph can use `/** ... */`. The generator renders the text literally. Ordinary comments stay in the source.

## Project pages

```sh
cwsc doc contracts/examples/lang-features/src/Entrypoints.cws --stdout
cwsc doc contracts/examples/terraswap -o reference
```

The first command shows the initializer and two documented parameters on `#configure`. The second writes a Markdown index and a page per source into `reference`. The default directory is `doc` inside the project's build directory.

The compiler selects the exported contract or unique leaf. An inherited handler carries its declaring contract's name and original documentation. Interface signatures can omit the body. Files containing only library declarations use the source filename as the page title.

## Package registry

```sh
cwsc doc --registry -o reference/packages
```

The [registry adapter](registry.ts) selects the active versions in the bundled catalog and resolves their dependencies from the same snapshot. The workspace build writes the resulting Markdown to `packages/doc/dist`. It needs no network access.

The [reference tests](tests/reference.test.ts) compare the generated handler and helper signatures with every active release's verified API in declaration order. The [registry verifier](../registry/verify.ts) checks the corresponding transaction tests. A reference page describes declarations and makes no claim about deployment.

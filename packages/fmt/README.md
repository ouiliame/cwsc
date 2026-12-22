# CWScript formatter

2026-12-22 · `cwsc fmt` · cosmwasm-std 1.5

The formatter gives each statement its own line and indents blocks by two spaces. It keeps strings and comments intact, including whitespace inside a block comment.

```cws
contract Counter{state{count:U32}exec #increment(){$state.count+=1; // one step
}}
```

The same contract after formatting reads as follows.

```cws
contract Counter {
  state {
    count: U32
  }
  exec #increment() {
    $state.count += 1; // one step
  }
}
```

## Files and checks

```sh
cwsc fmt --stdout contracts/examples/counter/src/Counter.cws
cwsc fmt --check contracts/examples/counter
cwsc fmt contracts/examples/counter
```

The first command prints one formatted file. The second prints paths that would change and exits with status 1 if any differ. The last command rewrites changed sources in place. A single `-` reads standard input and prints the result.

With no paths, the CLI looks for a project in the current directory. A project selects its `sourceDir`. An explicit directory without a manifest selects its CWScript files recursively. The formatter parses the whole selection before writing. A syntax error leaves every selected file untouched.

## Editor behavior

**Format Document** in [VS Code](../../editors/vscode/README.md) uses this formatter with the editor's tab settings. It preserves the presence or absence of the final newline. The CLI normally adds a final newline. A trailing `///` at end of file retains its original token kind.

## Test coverage

The [repository test](tests/format.test.ts) includes example projects, library packages, ports and linked web samples. It compares every token except whitespace, including comments on the lexer's hidden channel. A second formatting pass has to reproduce the exact same text.

The [editor tests](../../editors/vscode/test/service.test.mjs) also compare the generated Rust across the example projects. [Compiler status](../../STATUS.md) distinguishes Cargo checks from runtime tests.

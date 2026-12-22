<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../packages/brand/lockup-cosmwasm.svg">
  <img src="../packages/brand/lockup-cosmwasm-light.svg" width="406" alt="CWScript targets CosmWasm 1.5.">
</picture>

# Editor tools

[CWScript for VS Code](vscode) checks the open contract with the compiler in this repository. In [Counter](../contracts/examples/counter/src/Counter.cws), the hover on `#increment` shows how the Rust handler reads and updates the stored count.

[Tree-sitter for CWScript](tree-sitter) supplies an incremental parser, highlighting queries and symbol tags for editors that use Tree-sitter. The [corpus](tree-sitter/test/examples.json) tracks the declarations in every example project.

The compiler targets `cosmwasm-std` 1.5. The [compatibility table](../STATUS.md) distinguishes generated crates from contracts with runtime tests and explains the 2.x API changes.

CWScript is an independent project and is not affiliated with CosmWasm.

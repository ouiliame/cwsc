<picture>
  <source media="(prefers-color-scheme: dark)" srcset="packages/brand/lockup-cosmwasm.svg">
  <img src="packages/brand/lockup-cosmwasm-light.svg" width="406" alt="CWScript targets CosmWasm 1.5.">
</picture>

# CWScript

CWScript is a language for smart contracts. CosmWasm runs those contracts as WebAssembly on blockchains. The CWScript compiler generates a Rust crate that you can inspect and build with Cargo.

In [Counter](contracts/examples/counter/src/Counter.cws), one declaration defines both the message a caller sends and what happens to the stored count.

```cws
exec #increment() {
  $state.count += 1;
}
```

[Try the playground](https://cwscript.com/playground/) · [Run a local chain in Studio](https://cwscript.com/studio/) · [Read the language design](docs/design.md)

## Compatibility

The compiler targets **`cosmwasm-std` 1.5**. Version 2.0 added a payload to submessages and replies and changed address comparisons. The [migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) explain the API changes. CWScript has no 2.x target.

All 33 example crates pass Cargo checks. Six allow incomplete translations. The [status table](STATUS.md) lists those files and the eight contracts tested as WebAssembly.

## Local build

The [development guide](CONTRIBUTING.md) covers prerequisites and the workspace layout.

```sh
bun install
bun run build
bun run test
bun run cwsc build contracts/examples/counter
```

William Chen designed CWScript. The [credits](apps/web/src/content/credits/index.mdx) trace contributions across the compilers and tools.

[MIT license](LICENSE). CWScript is an independent project and is not affiliated with CosmWasm.

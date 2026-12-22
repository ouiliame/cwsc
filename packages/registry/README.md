# CWScript packages

A package supplies CWScript declarations that another contract can import. A contract that extends `Ownership` gets the owner's storage and the handlers for a two-step transfer. Both contracts compile into one Rust crate and share one address.

The [package directory](https://cwscript.com/packages/) covers the older `cosmwasm-std` 1.5 API. CosmWasm 2.0 added a payload to submessages and replies. The 2.x test API expects valid Bech32 addresses when a contract validates them. The [official migration guide](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) covers these changes.

<a name="first-import"></a>

## Import the ownership package

These commands work with the registry snapshot bundled into the CLI.

```sh
cwsc new meter
cd meter
cwsc search ownership --offline
cwsc add ownership --offline
```

A second file in the project, `src/Meter.cws`, can use the installed contract.

```cws
import { Ownership } from "ownership";

contract Meter extends Ownership {
  exec #reset() {
    if $info.sender != $state.owner { fail! OwnerOnly(); }
    if not $info.funds.is_empty() { fail! "Unexpected funds"; }
    $state.count = 0;
  }

  state { count: U32 }

  exec #advance() {
    if not $info.funds.is_empty() { fail! "Unexpected funds"; }
    $state.count = ($state.count ?? 0) + 1;
  }

  query #count() -> U32 { return $state.count ?? 0; }
}
```

`cwsc build` prints the manifest path for each generated crate. The [tested meter](../../contracts/lib/ownership/example.cws) also accepts a replacement value. The meter inherits its owner from `Ownership`. Before the first write, `$state.count ?? 0` returns zero and leaves storage empty.

<a name="manifest-and-lockfile"></a>

## Project manifest

Package commands use `cwsproject.json` in the current directory. An application can declare a dependency without publishing its own source.

```json
{
  "name": "meter",
  "version": "0.1.0",
  "dependencies": { "ownership": "^0.1.0" },
  "packagesDir": "packages"
}
```

## Package commands

| Command | Effect |
| --- | --- |
| `cwsc search owner` | Searches the index by name and description. This also works outside a project. |
| `cwsc add pausable` | Adds a caret range starting at the newest resolvable stable release. Also installs its dependency on ownership. |
| `cwsc add ownership@0.1.0` | Pins an exact release in the manifest. |
| `cwsc install` | Restores the exact graph in `cws.lock`. A new or changed manifest triggers resolution. |
| `cwsc update` | Reconsiders the whole graph within the declared ranges. An optional direct dependency name keeps other compatible pins where possible. |
| `cwsc remove pausable` | Removes the direct requirement and prunes unreachable packages from the lockfile. Cached archives remain available for offline use. |
| `cwsc publish --dry-run` | Checks a library and its example locally. Adding `--json` prints the archive. Publication requires a pull request. |

## Package names and imports

Package names start with a lowercase letter and use lowercase letters, digits and single hyphens. A package has one entry point. Imports use its bare name. Local project files still use relative paths ending in `.cws`. A project must declare every package it imports directly.

## Dependency resolution

The resolver chooses one version per package and backtracks when requirements conflict. It supports exact versions, caret and tilde ranges, wildcards, space-separated comparisons and alternatives with `||`. For example, `^0.1.0` accepts 0.1.2 and excludes 0.2.0. A dependency on a Git URL or local directory falls outside the static registry format.

## Package lockfile

The project commits `cws.lock` alongside its manifest. The lock records each selected version, the required ranges and a SHA-256 digest of the archive bytes. The CLI checks the bytes before installation and again when the compiler loads the packages. The digest protects an existing pin. The initial choice of registry and the first lockfile still need review.

<a name="offline-use-and-mirrors"></a>

## Offline package cache

`--offline` disables network requests and reads the cache or the bundled default registry. The shared cache follows `XDG_CACHE_HOME` and accepts a `CWSC_CACHE` override. Each project keeps installed archives under `packages/.cwsc/` by default. A custom `packagesDir` must stay inside the project. Builds work without a network connection.

## Registry mirrors

The CLI reads [index.json](https://cwscript.com/packages/registry/index.json) and `archives/<name>-<version>.json`. The public site emits these as ordinary static files. If that host is unavailable, the CLI announces when it uses the bundled snapshot. A custom mirror takes a directory path or an HTTP(S) base URL in `CWSC_REGISTRY`. A mirror needs its own cached index for offline searches.

## Browser package resolution

The browser compiler resolves the active releases bundled with it. It has no access to a visitor's project lockfile. The registry's editor links carry a self-contained copy of the example for the interpreter. The verifier compares that copy's generated Rust with the imported version. Simulated chains live in the visitor's tab.

## Registry pull requests

A library lives in `contracts/lib/<name>/`. The manifest has `"package": true`, a description, a semantic version and any dependency ranges. The [allowance manifest](../../contracts/lib/allowance/cwsproject.json) is a minimal example.

The archive includes only these files and the public package metadata.

- `src/lib.cws` contains the reusable declarations. Its imports name declared packages.
- `example.cws` imports the package and defines a concrete child contract.
- `README.md` explains the behavior and its limits in short paragraphs.

A package with dependencies needs `cwsc install` before its local dry run. The dry run prints the file list and digest. It performs no upload and executes no package scripts.

A registry change includes a [transaction test](../../contracts/lib/tests/packages.rs) in a Rust module named after the package with underscores in place of hyphens. The [test manifest](../../contracts/lib/Cargo.toml) points to the generated example crate. The [message sequence](examples.json) supplies the JSON shown on the package page and its expected result.

## Verify a package release

From the repository root, the following commands rebuild the snapshot and verify the release. They need Bun, Cargo and the repository's installed dependencies.

```sh
bun packages/registry/verify.ts --write
bun run build
bun test --timeout 30000 packages/registry
bun packages/registry/verify.ts
```

The verifier builds a consumer from the candidate archives, compares Cargo's paths with the manifests from that run and runs cw-multi-test against the generated contracts. It extracts the API from the composed syntax tree and the passing test names from the Rust test runner. A changed archive needs a new version. The [release catalog](catalog.json) retains old archives so existing locks still resolve.

The [website setup](../../apps/web/CONTRIBUTING.md) covers the static build. After the build, `node --test packages/registry/site.mjs` checks the served files, the search UI and every editor link. It uses the web workspace's Playwright dependency and accepts an installed Chromium executable in `CHROMIUM_PATH`.

The [credits](https://cwscript.com/credits/) distinguish the contributors to CWScript and its earlier tools. The token packages adapt this repository's [liquidity token](../../contracts/examples/terraswap/src/TerraswapToken.cws) and [NFT example](../../contracts/examples/cw721-nft/src/CW721Nft.cws). Their READMEs describe the supported subsets of CW20 and CW721.

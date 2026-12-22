# The CWScript universe

The CWScript site puts a language and its tools in one place. A reader can change a line of Counter, see the Rust it produces and send a message to a simulated instance without installing a compiler.

The visual premise is a public works department with a single product, a small orange square. The old [Terran One cube](original/terran-one.svg) gives the tools their symbol. The CWScript square is one face of that cube. The department and its staff belong to the [illustrations](DIRECTION.md). The [credits](../../apps/web/src/content/credits/index.mdx) identify the people who built the language and its predecessors.

## From a first example to a contract

The first page explains what a smart contract does and where CWScript fits. A second question follows immediately. Which chains can run the result?

The compiler targets the older `cosmwasm-std` 1.5 API. The [compatibility table](../../STATUS.md) distinguishes what compiles from what has run. A chain guide needs the runtime version, any required bindings and the test that establishes compatibility. A transaction in a browser simulation establishes local behavior only.

The documentation design puts an editable CWFiddle example beside the explanation. Installation instructions belong with local development. Each example should open in Studio with the same source and preserve the reader's edits.

## Tools

| Surface | Design goal |
| --- | --- |
| Language | A tutorial introduces messages and storage. The reference gives precise rules. Design and history pages explain how those rules came about. |
| Studio | A reader can move from a small editor to a complete contract and compare it with generated Rust. The earlier CWFiddle project inspired this workflow. |
| CWSimulate | A test chain runs in the current tab. A reader can deploy two contracts, switch senders and replay an earlier transaction. |
| Visualizer | A reader can follow a handler through changes in storage and outgoing messages. The source, syntax tree and Rust views refer to the same contract. Only the interpreter can show individual statements. |
| Explorer | Blocks, transactions and contract state reflect the local chain. Every chain view identifies the simulation. |
| Packages | A library page pairs the source with a tested consumer. The CLI resolves dependencies with `cwsc add` and records exact versions in `cws.lock`. |
| Academy | Each exercise teaches a CosmWasm operation through a small edit. A fresh simulation checks the result and shows where it differs from the expected outcome. |
| Editors | VS Code and the web share one syntax definition. Tree-sitter supplies incremental parsing for editors. |

## Contract ports

The planned collection pairs examples for major CosmWasm chains with ports of open-source contracts. DAO DAO is the first large project proposed for that collection. Each [port](../../contracts/ports) needs an upstream revision, attribution, a description of the supported subset and tests against that subset. A port implies no endorsement or adoption by the upstream project.

## Distribution

One Bun workspace repository holds the tools and documentation. Turborepo builds the static site for Cloudflare at [cwscript.com](https://cwscript.com/). The compiler and simulations run locally in the browser. The registry consists of static files. A preview under another path uses the [site configuration](../../apps/web/site.mjs).

Public claims about releases and users need a verifiable source. The scale of the fictional department belongs in the pictures.

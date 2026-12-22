# CWSimulate contributors and licenses

William Chen started the JavaScript CosmWasm VM and the original chain simulator. The browser tools were a team effort. This edition uses the published VM and new code for the simulated chain. It shares types and value helpers with the [CWScript interpreter](../engine).

## The JavaScript VM

William Chen (ouiliame) made the [first VM commit](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/4d2e85d5f) in February 2022. He later added [reply handling](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/b846df3af) and [debug messages and generic queries](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/3cf396fab).

| Contributor | Work in cosmwasm-vm-js |
| --- | --- |
| sascha1337 | [Canonical address conversion](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/c1cfdafd7) and [contract cryptography](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/2610e9611) |
| Bunchhieng | [Address validation](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/9b0d3042b) and [iterator fixes](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/7b7e27323) |
| Kiruse | [Storage key enumeration](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/575a425db) and [the query base class](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/3f64c2bfc) |
| Luke Wilson (lukedawilson) | [Iterator result encoding](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/b979f999f) and [scan ordering](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/331c852af) |
| sklivvz | [Access to exports for memory inspection](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/77aec2814) |
| zmarouf | [Package publishing](https://github.com/hyperweb-io/cosmwasm-vm-js/commit/c1ea3c206) |

## The simulator and its browser tools

In September 2022 Chen added [the chain and contract code](https://github.com/hyperweb-io/cw-simulate/commit/b48c3694e) to cw-simulate. His later commits cover [submessages](https://github.com/hyperweb-io/cw-simulate/commit/6e70a86ab) and [traces](https://github.com/hyperweb-io/cw-simulate/commit/81abe576e). His UI contributions include [changes to the executor and inspector](https://github.com/hyperweb-io/cw-simulate-ui/commit/3691f43fa).

| Contributor | Work across the projects |
| --- | --- |
| Yogesh Dabral (dabralyogesh) | [Initial cw-debug UI](https://github.com/hyperweb-io/cw-simulate-ui/commit/46e233be2), [message controls](https://github.com/hyperweb-io/cw-simulate-ui/commit/7e546777d), [state diffs](https://github.com/hyperweb-io/cw-simulate-ui/commit/613eb046c), [queries at a selected step](https://github.com/hyperweb-io/cw-simulate-ui/commit/bc051d175) and [balances from snapshots](https://github.com/hyperweb-io/cw-simulate/commit/b3303f698) |
| Kiruse | [Transactional storage](https://github.com/hyperweb-io/cw-simulate/commit/f23ddf709), [historical queries](https://github.com/hyperweb-io/cw-simulate/commit/3c5dfd9ec), [persistence](https://github.com/hyperweb-io/cw-simulate/commit/2ef53cbd8) and [the React bridge](https://github.com/hyperweb-io/cw-simulate-ui/commit/216cd6b1f) |
| Bunchhieng | Bank [send](https://github.com/hyperweb-io/cw-simulate/commit/b5b7b5fd0) and [burn](https://github.com/hyperweb-io/cw-simulate/commit/26fc21add), [the JSON editor](https://github.com/hyperweb-io/cw-simulate-ui/commit/6eceb59c6), [sample contracts](https://github.com/hyperweb-io/cw-simulate-ui/commit/57b061a79) and [the separate React hooks project](https://github.com/hyperweb-io/use-cw-simulate/commit/ef84b1884) |
| Luke Wilson | [Bank failure tests](https://github.com/hyperweb-io/cw-simulate/commit/fba1bbe25), [chain navigation](https://github.com/hyperweb-io/cw-simulate-ui/commit/362ea9202) and [step selection](https://github.com/hyperweb-io/cw-simulate-ui/commit/9c6c9c4ce) |
| sklivvz | [Early mock environment](https://github.com/hyperweb-io/cw-simulate-ui/commit/639d53d83) and [memory inspector](https://github.com/hyperweb-io/cw-simulate-ui/commit/60eba882a) |
| zmarouf | [Simulator release automation](https://github.com/hyperweb-io/cw-simulate/commit/8d362f836) and [UI build integration](https://github.com/hyperweb-io/cw-simulate-ui/commit/be3d9693e) |
| MbBrainz | [WasmSwap sample for Juno](https://github.com/hyperweb-io/cw-simulate-ui/commit/486b4e7a8) |

The standalone Rust test contract has its own history. Chen [initialized the repository](https://github.com/hyperweb-io/cw-simulate-tests/commit/9b539d4cc) and added [bank messages](https://github.com/hyperweb-io/cw-simulate-tests/commit/a48a996a4) and [debug output](https://github.com/hyperweb-io/cw-simulate-tests/commit/d9dc47aad). Kiruse [added an instantiation command](https://github.com/hyperweb-io/cw-simulate-tests/commit/6ae46aace).

The CWScript compiler has a separate history. Examples include mconcat’s [symbolic evaluation](https://github.com/ouiliame/cwsc/commit/8480e764d4da3572d8c8e58ed061086ee85d2631) and pyramation’s [license and disclaimer update in the earlier compiler](https://github.com/hyperweb-io/cwsc/commit/c4cf2081ff79b20c58e65f4e742bbb9706aa4c04).

## Source and license checks

| Project | License evidence and use here |
| --- | --- |
| [cosmwasm-vm-js](https://github.com/hyperweb-io/cosmwasm-vm-js/tree/fb9a145029709ba572532d08101cce35c301b8ea) | [MIT](https://github.com/hyperweb-io/cosmwasm-vm-js/blob/fb9a145029709ba572532d08101cce35c301b8ea/LICENSE). The runtime depends on [@terran-one/cosmwasm-vm-js 0.2.16](https://www.npmjs.com/package/@terran-one/cosmwasm-vm-js/v/0.2.16). |
| [cw-simulate](https://github.com/hyperweb-io/cw-simulate/tree/32d952c6d1bb3dc60f192ce3a885784bc9a03f4e) | [npm 2.8.4](https://www.npmjs.com/package/@terran-one/cw-simulate/v/2.8.4) declares MIT. The repository has licenses under proto and no root license file. The transaction and bank code here is new. |
| [cw-simulate-ui](https://github.com/hyperweb-io/cw-simulate-ui/tree/f4d36310670a4490d66cec372af64fb3ee6fbbe8) | No root license file. The browser test page is new. |
| [use-cw-simulate](https://github.com/hyperweb-io/use-cw-simulate/tree/ef84b1884a3fb15508dd86c01291228dbab8cc12) | No root license file. No hooks copied. The historical execute and query hooks were stubs. |
| [cw-simulate-tests](https://github.com/hyperweb-io/cw-simulate-tests/tree/6ae46aace33c1d277c2d2c6d0e72ea62ac867ffc) | [Apache-2.0](https://github.com/hyperweb-io/cw-simulate-tests/blob/6ae46aace/LICENSE). The scenarios here use this repository’s [Rust behavior tests](../compiler/tests/behavior/tests) as their reference. |

The bundle build collects dependency license texts in `dist/NOTICE.txt`. The npm archive for @cosmjs/encoding refers to the [CosmJS license](https://github.com/cosmos/cosmjs/blob/v0.28.13/LICENSE) and [notice](https://github.com/cosmos/cosmjs/blob/v0.28.13/NOTICE) without shipping those files. The build uses the copies in [licenses](licenses).

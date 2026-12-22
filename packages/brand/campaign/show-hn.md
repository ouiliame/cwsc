# Show HN: CWScript, a language that compiles to Rust for CosmWasm 1.5

https://cwscript.com/tour/

CWScript is a language for smart contracts. In CosmWasm, a client sends a message to a contract and the contract decides which code to run. In Rust the message type and the code that handles it can live in different files. CWScript puts the two together and generates the Rust that connects them.

The tour runs in a browser without a wallet. Step 8 has a counter that only the owner can reset. Bob’s reset fails, and the same message from Alice succeeds. The last example sends a message between two contracts.

For anyone interested in the compiler, https://cwscript.com/rust/ compares two CWScript contracts with handwritten Rust. The test passes the same JSON messages to both implementations. The generated Rust is longer than either source, partly because the compiler emits helper types even for very small contracts.

The compiler targets the older cosmwasm-std 1.5 API. The tour opens with a TerraSwap trade and includes ten short interpreter examples. Changing the trade runs compiled WebAssembly on a local simulator. Some historical examples still contain incomplete paths that pass Cargo’s type checks. The status page lists them at https://cwscript.com/status/.

The casebook at https://cwscript.com/casebook/ covers parts of DAO DAO, Anchor, Astroport, Mars, Mirror and TerraSwap. William Chen directed AI agents to build the December 2026 additions.

Feedback on the distinction between local calls and queued messages would be useful, especially places where the syntax suggests that a change has already happened.

Source and contributors

https://github.com/ouiliame/cwsc

https://cwscript.com/credits/

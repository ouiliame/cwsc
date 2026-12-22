# CWScript, a smart contract language for CosmWasm

CWScript lets you write the rule for a message in the same place you declare the message. The compiler generates Rust for CosmWasm, a system that runs smart contracts on a blockchain. You can [try the language in your browser](https://cwscript.com/tour/) without connecting a wallet.

![A factory press delivers a single square. The increment handler adds one to the stored count.](cards/01-home-1200x630.webp)

## Owner permissions

A print shop keeps a count of the sheets it has printed. Anyone working at the press can add one. Only the owner can reset the count.

Suppose the owner asks whether a member of the crew could set the count back to zero. In the [Counter contract](https://cwscript.com/tour/#counter), the part to review is the handler for the reset message.

```cws
exec #reset(count: U32?) {
  if $info.sender != $state.owner {
    fail! Unauthorized();
  }

  $state.count = count ?? 0;
}
```

The caller can supply a new count or leave it out. Before using either value, the contract compares the sender’s address with the owner’s address. If they differ, the call fails. The default of zero applies only after the check passes.

In the tour, Alice owns the counter and Bob sends the reset. The count stays at 7. Change the sender to Alice and send exactly the same message. The count falls to zero.

## Generated Rust

A client can still send an ordinary CosmWasm message. The compiler generates the Rust type that describes the message and the code that routes it to the right handler. In [CWFiddle](https://cwscript.com/studio/?pipeline), selecting a handler in the contract model highlights its Rust implementation.

![The compiler view connects the increment handler to the corresponding Rust function.](screenshots/cwfiddle.webp)

The [Rust comparison](https://cwscript.com/rust/) includes two contracts written both ways. For the small tally, the CWScript source takes 12 nonblank lines and the handwritten Rust takes 41. The compiler emits 151 lines of Rust, including helper types. Those numbers describe these files. A Rust developer can choose a different storage format or use a library that CWScript cannot call directly.

## Contract simulations

A more involved case is a trade. In the [TerraSwap example](https://cwscript.com/simulate/?scenario=terraswap), a pool holds two assets. As a trader buys more of the second asset, the amount left in the pool falls. CWSimulate can replay the trade with a larger offer and show both sets of balances.

The pool runs compiled WebAssembly locally when you change an offer. The [gallery](https://cwscript.com/simulate/) opens with recorded transactions so you can inspect the original trade before changing it. Ten smaller examples in the tour use an interpreter that shows individual assignments.

The [casebook](https://cwscript.com/casebook/) follows transactions through six applications, including a vote in DAO DAO and an interest payment in Anchor. These examples cover selected operations from the original contracts. No example sends a transaction to a public chain.

## CosmWasm version

CWScript targets the older `cosmwasm-std` 1.5 library. The [2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe changes including a new payload field for submessages and replies. A newer chain may accept a module built against 1.5. The [chain survey](https://cwscript.com/chains/) identifies the files checked offline and the rules used for each check.

William Chen designed CWScript. He directed AI agents to build the December 2026 additions. The [contributor history](https://cwscript.com/credits/) traces the language through several compilers and credits the people who built its tools. The [repository](https://github.com/ouiliame/cwsc) includes the compiler, its tests and the examples used in the documentation.

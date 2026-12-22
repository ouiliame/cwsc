# <img src="packages/brand/logo.svg" width="48" alt=""> CWScript

CWScript is a language for writing smart contracts that compiles each message and its handler into Rust for CosmWasm.

<img src="packages/brand/original/cosmwasm-logo-official.svg" width="22" alt=""> **Targets CosmWasm 1.5**

[Try CWScript](https://cwscript.com/tour/) · [Documentation](https://cwscript.com/start/cwscript/) · [CWFiddle](https://cwscript.com/studio/) · [Contract ports](https://cwscript.com/ports/)

## Counter in CWScript and Rust

CosmWasm runs programs on a blockchain. A program called a smart contract can keep a count that anyone can read. To add one, a caller sends the message `{"increment":{}}`. The contract saves the new value for the next caller.

In [Counter](contracts/examples/counter/src/Counter.cws), the declaration of `#increment` gives the message its name and defines the change it makes. The compiler generates a Rust enum variant and routes the message to the function on the right.

<table>
<tr><th>CWScript</th><th>Generated Rust handler</th></tr>
<tr><td valign="top"><pre lang="rust">exec #increment() {
  $state.count += 1;
}</pre></td>
<td valign="top"><pre lang="rust">pub fn exec_increment_impl(mut ctx: ExecuteCtx)
    -&gt; Result&lt;Response, ContractError&gt; {
    let mut _response = Response::new();
    COUNT.update(ctx.deps.storage, |mut c| -&gt; StdResult&lt;_&gt; {
        c += 1;
        Ok(c)
    })?;
    Ok(_response)
}</pre></td></tr>
</table>

[Run Counter](https://cwscript.com/#counter) or [inspect the complete generated Rust](packages/compiler/tests/golden/lib.rs.snap).

## Contract simulations

The [TerraSwap pool](https://cwscript.com/simulate/?scenario=terraswap) holds two tokens. Change the amount Bob offers and compare how much of the other token he receives. The first view shows a recorded run of the compiled WebAssembly. Changing the offer runs the contract in your browser.

[![CWSimulate showing the TerraSwap pool reserves and the result of Bob’s trade](packages/brand/terraswap-demo.webp)](https://cwscript.com/simulate/?scenario=terraswap)

The [casebook](https://cwscript.com/casebook/) follows transactions through selected parts of six applications. In [DAO DAO](https://cwscript.com/casebook/dao-dao/), a member can still vote on an open proposal after leaving the group. The contract checks membership at the block when voting began.

## Quick start

Use [Bun](https://bun.sh/) 1.5 with Node.js 22.12 or later. Run these commands in a shell with Git installed. Choose a new directory name if `my-counter` already exists.

```sh
git clone https://github.com/ouiliame/cwsc.git
cd cwsc
bun install --frozen-lockfile
bun run cwsc new my-counter
bun run cwsc test my-counter
bun run cwsc build my-counter
```

Look for `2 passed` and `0 failed`. The second test checks that subtracting one from zero fails and leaves the count unchanged. Edit `my-counter/src/Counter.cws` and repeat the last two commands.

With stable Rust and Cargo installed, you can type-check the generated crate.

```sh
cargo check --manifest-path my-counter/build/counter/Cargo.toml
```

The [installation guide](https://cwscript.com/learn/install/) covers WebAssembly builds. The [language reference](https://cwscript.com/language/contracts/) describes contract declarations, and the [compiler guide](https://cwscript.com/compiler/) traces a message through code generation.

## Compiler status

CWScript targets the older `cosmwasm-std` 1.5 API. [CosmWasm 2.0](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) added a `payload` field to submessages and replies and changed how tests validate addresses. The generated Rust uses the 1.5 types.

- All 33 example crates pass Cargo checks. Six opt into partial translation and can fail at runtime. The [status table](STATUS.md) identifies those files.
- The [chain survey](https://cwscript.com/chains/) covers 26 networks. Eight release files passed offline checks against nine configurations that matched the sampled chain software. Additional results use comparison or older builds. The checks involved no live deployments.

[Contributing](CONTRIBUTING.md) lists the tools needed to run the full suite. The [port tests](contracts/ports/README.md) describe which comparisons use upstream source.

## Credits and licence

William Chen designed CWScript and wrote the Rust renderer in this compiler. mconcat contributed symbolic evaluation and type inference. In December 2026 Chen directed AI agents to extend the compiler and build the browser tools, documentation and ports.

[Contributor history](https://cwscript.com/credits/) distinguishes the earlier projects, including Kiruse’s parser work, pyramation’s licence and README changes, Yogesh Dabral’s (`dabralyogesh`) documentation and CWFiddle work, and zmarouf’s CWFiddle export changes.

The compiler is [MIT licensed](LICENSE). Individual ports retain their own licences and notices. CWScript is independent of CosmWasm and the projects represented in the examples.

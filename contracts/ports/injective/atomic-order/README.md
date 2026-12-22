# Atomic spot orders on Injective

[AtomicOrder](src/AtomicOrder.cws) buys one token with another through Injective’s exchange. An atomic order lets the contract receive the result of a trade in the same transaction. The contract can then send the purchased tokens and the unused deposit back to the buyer.

This independent port targets **cosmwasm-std 1.5**. Use it with test funds only. Like the original example, the contract counts the first coin in a deposit without checking its denomination. It also checks the order value before it knows the fee.

## Order messages

An instance trades on one market. The market ID below comes from the [upstream test](https://github.com/InjectiveLabs/cw-injective/blob/54c7f4f10b65ffae5b720fc3a6c7efd4bf2feb0f/contracts/atomic-order-example/src/tests.rs). The mock exchange identifies that market as INJ/USDT.

```json
{"market_id":"0x78c2d3af98c517b164070a739681d4bd4d293101e7ffc3a30968945329b47ec6"}
```

The buyer sends a deposit along with a request to buy 8 INJ at a price of 1,000 USDT each.

```json
{"swap_spot":{"quantity":"8","price":"1000"}}
```

The exchange identifies the contract’s trading account by its address and a 12-byte suffix. The default account has twelve zero bytes. The contract supplies that account in a `create_spot_market_order` message and saves the buyer’s address until the exchange replies.

The test exchange reports a cost of 8,000 and a fee of 36. With a deposit of 9,000 the buyer receives 8 INJ and 964 USDT. The upstream Rust fixture spells the deposit denomination `usdt` and the return denomination `USDT`. Those strings differ. The test checks the outgoing bank message without asking a bank to settle the trade.

## CWFiddle exchange mock

Open the generated `build/fiddle.html` from the [verification step](#local-verification). Select **Atomic spot order** and run the prefilled message. To see the deposit check, restart and reduce the amount under `funds` to `"7999"`.

The [local session](tests/fiddle.mjs) accepts only the sample market and order. It uses a fixed address and supplies the trade bytes from the upstream reply. The mock bank gives the contract 8 INJ at the start and uses uppercase USDT throughout. The exchange never debits the cost from the contract. The [second example](../market-rules) lets you change the price without submitting an order.

## Local verification

Use the [development tools](../../../../CONTRIBUTING.md), the Rust Wasm target and [cosmwasm-check 2.1.6](https://crates.io/crates/cosmwasm-check/2.1.6). The script accepts the checker on the search path or in the [versioned checker directory](../../../../docs/release.md). Run from the workspace root.

```sh
bash contracts/ports/injective/atomic-order/verify.sh
```

The script checks the upstream archive against its pinned digest. It runs both original tests on the Rust contract and again on the generated contract. The [adapter](tests/port.rs) passes the upstream query through to the same mock and copies the protobuf response bytes into the older reply field. An additional test compares the outgoing exchange JSON and reply ID directly.

### Injective v1.20.3 capabilities

The offline check uses a **historical** configuration. The [v1.20.3 application](https://github.com/InjectiveFoundation/injective-core/blob/5c3143ed621ed4e4a5d74d64ea952f5a8cda4c1f/injective-chain/app/app.go#L1352-L1355) adds `injective` to the built-in list. The [pinned keeper](https://github.com/InjectiveFoundation/injective-core/blob/5c3143ed621ed4e4a5d74d64ea952f5a8cda4c1f/go.mod#L325) defines that list in `x/wasm/keeper/capabilities.go` in the [Go module archive](https://proxy.golang.org/github.com/!injective!labs/wasmd/@v/v0.53.3-inj.3.zip). The [wasmvm v2.1.5 dependency](https://github.com/InjectiveFoundation/injective-core/blob/5c3143ed621ed4e4a5d74d64ea952f5a8cda4c1f/go.mod#L19-L20) uses [cosmwasm-vm 2.1.6](https://github.com/CosmWasm/wasmvm/blob/v2.1.5/libwasmvm/Cargo.lock).

The [current chain profile](../../../../packages/compiler/src/cli/chains.json) has no verified keeper list for `injective-1`. The generated modules also omit the original binding’s `requires_injective` export. A checker pass cannot establish that a host provides the exchange route or the reply format the contract needs.

## Source and differences

Markus Waas is the author listed in the [manifest](https://github.com/InjectiveLabs/cw-injective/blob/54c7f4f10b65ffae5b720fc3a6c7efd4bf2feb0f/contracts/atomic-order-example/Cargo.toml) for [atomic-order-example 0.2.0](https://github.com/InjectiveLabs/cw-injective/tree/54c7f4f10b65ffae5b720fc3a6c7efd4bf2feb0f/contracts/atomic-order-example). The port and the [exchange types](bindings/src/lib.cws) retain the [Apache 2.0 license](LICENSE) and [Injective Labs notice](NOTICE).

Upstream uses cosmwasm-std 3.0.5. The [2.0 migration notes](https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200) describe how a submessage can pass a payload to its reply handler. Version 2.0 also removed direct equality checks between an `Addr` and a string literal.

The port saves the buyer’s address in contract storage until the reply arrives. The original reads `msg_responses[0].value`. Version 1.5 needs the protobuf bytes in `SubMsgResponse.data`.

The port accepts 20-byte contract addresses. It rejects nonpositive quantities or prices and a second order while the first awaits a reply. Input decimals use `SignedDecimal256`. The reply decoder expects short strings of nonnegative integer digits scaled by 10¹⁸. It rounds down to whole coin units and returns errors on overflow or a deposit shortfall. It cannot decode an arbitrary protobuf message or a negative fee.

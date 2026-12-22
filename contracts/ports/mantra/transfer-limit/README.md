# MANTRA token factory transfer limits

The MANTRA token factory can call a contract before the bank moves a token. A blocking hook can reject a transfer above a limit. A tracking hook records a transfer, and the bank ignores errors from that hook. [TransferLimit](src/TransferLimit.cws) implements both callbacks for **cosmwasm-std 1.5**.

The [local CWFiddle page](../fee-collector#local-verification) uses a mock bank. Select **Transfer limit** to start with a limit of 10 units. The mock bank sends this privileged message through the contract’s `sudo` entry point.

```json
{"block_before_send":{"from":"alice","to":"bob","amount":{"denom":"factory/issuer/pass","amount":"10"}}}
```

Change the amount to `"11"`. The blocking hook rejects it. Select `mock/track_before_send` and run the same amount, then query `last_tracked`. The result is `"11"`.

The [binding package](bindings/src/lib.cws) follows MANTRA’s [callback types](https://github.com/MANTRA-Chain/mantrachain/blob/43387ac141f96deec73f9104b832757f991375df/x/tokenfactory/types/before_send.go) and [bank hook implementation](https://github.com/MANTRA-Chain/mantrachain/blob/43387ac141f96deec73f9104b832757f991375df/x/tokenfactory/keeper/before_send.go). In the simulation, choosing a sender does not grant access to `sudo`. The mock bank delivers the callback itself. The example leaves registration to the token administrator and moves no coins.

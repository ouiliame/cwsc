# Ticket denominations on Terra

Terra’s token factory lets a contract register a name for a native token. A denomination is the name the bank uses to identify that token. [TicketDenom](src/TicketDenom.cws) lets the organizer register `ticket` once and shows the full name that wallets would use.

In the [local CWFiddle page](../terraswap-router#cwfiddle-swap-simulation), select **Ticket denomination**. The mock query returns `factory/contract0/ticket` even before registration. The name follows from the creator address and the chosen suffix. A successful lookup alone cannot tell you whether the name is registered.

Send `{"register":{}}` as Alice. The contract sets `registered` to true and sends this request to the mock host.

```json
{"token":{"create_denom":{"subdenom":"ticket"}}}
```

The mock checks the request. It neither charges a creation fee nor issues tokens. A second registration fails. Restart and switch to Bob to check the permission rule.

The [typed bindings](bindings/src/lib.cws) follow Terra’s [creation message](https://github.com/phoenix-directive/core/blob/acec79e3c2c3f0695dd98d8e4b9f5cf3424b2429/x/tokenfactory/bindings/types/msg.go) and [full denomination query](https://github.com/phoenix-directive/core/blob/acec79e3c2c3f0695dd98d8e4b9f5cf3424b2429/x/tokenfactory/bindings/types/query.go). The [wire test](tests/wire.rs) checks the generated Rust messages for **cosmwasm-std 1.5**. Run it with the [Terra verification script](../terraswap-router/verify.sh).

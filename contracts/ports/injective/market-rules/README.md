# Minimum order value on Injective

[MarketRules](src/MarketRules.cws) checks whether the price times the quantity reaches a spot market’s minimum order value. The exchange calls this minimum `min_notional`. A trading interface can display the result before the buyer submits an order.

Select **Minimum order value** in the [local CWFiddle page](../atomic-order#cwfiddle-exchange-mock). The mock INJ/USDT market sets the minimum at 1 USDT. This query reaches it exactly.

```json
{
  "check_value": {
    "market_id": "0x78c2d3af98c517b164070a739681d4bd4d293101e7ffc3a30968945329b47ec6",
    "quantity": "2",
    "price": "0.5"
  }
}
```

Change the price to `"0.49"`. The value falls to 0.98 USDT and `meets_minimum` becomes false. An order that reaches the minimum can still violate the exchange’s rules for price or quantity increments.

The contract targets **cosmwasm-std 1.5**. It uses the [typed spot market query](../atomic-order/bindings/src/lib.cws) adapted from [Injective’s exchange bindings](https://github.com/InjectiveLabs/cw-injective/tree/54c7f4f10b65ffae5b720fc3a6c7efd4bf2feb0f/packages/injective-cosmwasm). The [verification script](../atomic-order/verify.sh) runs both boundary cases against the upstream mock and checks the release with the [historical v1.20.3 profile](../atomic-order#injective-v1203-capabilities).

# TerraSwap example

The [factory](../contracts/examples/terraswap/src/TerraswapFactory.cws) creates a market for two assets. The [pair](../contracts/examples/terraswap/src/TerraswapPair.cws) holds the reserves. A separate [token](../contracts/examples/terraswap/src/TerraswapToken.cws) represents each provider's share of those reserves. These contracts demonstrate a constant product pool on cosmwasm-std 1.5.

```sh
bun run cwsc build contracts/examples/terraswap
bun run test:contracts
```

The handwritten [Rust sketch](../contracts/examples/terraswap/src/terraswap_pair.rs) records an earlier design. The build reads the `.cws` sources.

The [transaction tests](../packages/compiler/tests/behavior/tests/terraswap.rs) use the generated Rust contracts in cw-multi-test. Both the native coin bank and outgoing Wasm messages participate in the transactions.

## Pair creation

The factory receives the pair and token code IDs at instantiation. A caller creates a native market with a message like this one.

```json
{"create_pair":{"asset_infos":[
  {"native_token":{"denom":"uaaa"}},
  {"native_token":{"denom":"ubbb"}}
]}}
```

The factory instantiates a pair as a submessage. The pair instantiates its own liquidity token and stores the token address in a success reply. The factory then queries the finished pair and registers it under both asset orders. A second request in reverse order fails with `DuplicatePair`.

A CW20-style asset uses `{"token":{"contract_addr":"..."}}`. The factory queries its decimal count. Native denominations default to 6 decimal places unless the factory owner supplies a value. All amounts and belief prices use base units.

<a name="a-trade"></a>

## Liquidity deposits

The first provider deposits 100,000 uaaa and 400,000 ubbb. The pair mints 200,000 shares, the integer square root of the product. Later deposits mint the smaller of the two proportional share amounts. The provider can set a tolerance for the difference. The pool keeps any excess within tolerance.

## Swap pricing and commission

For a swap of 10,000 uaaa, the caller attaches those coins to the transaction and sends this message.

```json
{"swap":{
  "offer_asset":{"info":{"native_token":{"denom":"uaaa"}},"amount":"10000"},
  "max_spread":"0.10"
}}
```

| Calculation | Result in ubbb |
| --- | ---: |
| Spot quote at the initial reserve ratio | 40,000 |
| Gross output, rounded down from 400,000 × 10,000 / 110,000 | 36,363 |
| Spread against the spot quote | 3,637 |
| Commission retained in the pool, rounded down from 3 per thousand | 109 |
| Payment to the recipient | 36,254 |

The pair checks the gross output against the spot quote or the caller's belief price. The default spread limit and deposit tolerance are both 0.5%. The example implements forward and reverse quotes. The tests check the quoted amounts against transfers and verify that failed transactions restore reserves and balances.

<a name="token-transfers-and-withdrawal"></a>

## Token transfers

A token deposit uses an allowance and a transfer from the provider. A token swap uses the token's `send` operation with a binary JSON swap request. The pair derives the offered token from the caller. Only the pair can call its internal `#exchange` handler.

## Liquidity withdrawals

A provider withdraws by sending shares to the pair through the liquidity token. The hook contains the base64 encoding of `{"withdraw_liquidity":{}}`. The pair checks the caller, burns the shares and pays out each asset in proportion to the supply. Integer division leaves any remainder in the pool until the final withdrawal.

<a name="scope"></a>

## Token and pool limitations

This is a teaching example. The token implements the operations the pool needs and a few additional transfers. It omits features of a full CW20 implementation such as expiring allowances and account enumeration. Its initializer accepts a minter and starts with zero supply.

The pair accounts for reserves through its handlers. A direct donation outside those handlers does not credit shares. Token contracts must honor transfers and hooks. There is no production security review or claim of compatibility with a deployed exchange.

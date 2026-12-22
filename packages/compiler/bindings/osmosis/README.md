# Osmosis pool manager

The operator supplies a list of pools, an input coin and a positive minimum output. The contract sets its own address as sender and encodes [MsgSwapExactAmountIn](https://github.com/osmosis-labs/osmosis/blob/6972bfd827607b0bb3a54b8295a7e5edf0592a72/proto/osmosis/poolmanager/v1beta1/tx.proto) with one [route](https://github.com/osmosis-labs/osmosis/blob/6972bfd827607b0bb3a54b8295a7e5edf0592a72/proto/osmosis/poolmanager/v1beta1/swap_route.proto) per hop. The pool manager enforces the minimum. The output query reads the amount string from an encoded response.

The test compares a two-hop request against a fixed protobuf fixture and checks the Stargate envelope. It uses a mock host and does not simulate pool liquidity.

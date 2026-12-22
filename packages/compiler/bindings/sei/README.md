# Historical Sei oracle

The example sends [SeiQueryWrapper](https://github.com/sei-protocol/sei-cosmwasm/blob/2d416bfc8ad48ef1190c78bf503bdafb38c6d8d3/packages/sei-cosmwasm/src/query.rs) requests for exchange rates and time-weighted averages. The host supplies the rates. A zero-second window fails before the request.

The mock preserves the [response shapes](https://github.com/sei-protocol/sei-cosmwasm/blob/2d416bfc8ad48ef1190c78bf503bdafb38c6d8d3/packages/sei-cosmwasm/src/proto_structs.rs), including the quoted update height. The offline Sei profile is for comparison. It does not establish upload availability.

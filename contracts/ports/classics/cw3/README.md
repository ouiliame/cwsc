# CW3 fixed multisig

A multisig lets several voters control a shared account. CW3 defines messages for proposing actions and voting on them. In this fixed group the voters and their weights are set when the account is created.

[Run the payment](https://cwscript.com/simulate/?scenario=fixed-multisig) · [CWScript](src/Multisig.cws) · [Messages](scenario.json)

## Payment approval and rollback

Alice's proposal includes a bank transfer and counts as a yes vote of weight one. Bob adds two, meeting the threshold of three. The proposal stores the recipient and amount. Whoever triggers execution can only send the approved payment.

At step 5 the contract marks the proposal executed before it sends the transfer. The bank rejects the transfer because the account holds only 12 of the 15 coins it needs. The transaction rolls back, restoring the proposal to `passed`. Step 7 succeeds after a deposit. [Compare payments of 12 and 13](https://cwscript.com/simulate/?scenario=fixed-multisig&block=5&compare=1&a.amount=12&p.amount=13) to see the effect of a one-coin shortfall.

## CW3 message coverage

The [comparison tests](../tests/compare.rs) adapt [`test_execute_works` and `test_close_works`](https://github.com/CosmWasm/cw-plus/blob/d33824679d5b91ca0b4615a8dede7e0028947486/contracts/cw3-fixed-multisig/src/contract.rs). They also check a repeated vote and execution after the voting deadline. A proposal approved in time can still execute. An open proposal that missed the deadline can only close.

The port supports `propose`, `vote`, `execute` and `close`, plus individual proposal, vote and threshold queries. It requires an absolute count and the configured voting period. Leave `latest` empty. It rejects duplicate voter addresses and omits list queries, percentage thresholds and quorum rules.

Adapted December 22, 2026 from [cw3-fixed-multisig 1.1.2](https://github.com/CosmWasm/cw-plus/tree/d33824679d5b91ca0b4615a8dede7e0028947486/contracts/cw3-fixed-multisig). The package credits Ethan Frey. Copyright 2021,2022 Confio GmbH. [Apache-2.0](LICENSE) · [Notice](NOTICE)

# NFT marketplace escrow

A non-fungible token (NFT) identifies a particular item by its collection contract and token ID. In an escrow sale the marketplace holds that item until a buyer pays or the seller withdraws it.

[Run the sale](https://cwscript.com/simulate/?scenario=nft-escrow) · [Marketplace](src/Escrow.cws) · [Certificate](src/Certificate.cws) · [Messages](scenario.json)

## Listing and purchase

The owner calls `send_nft` on the collection. The collection transfers certificate 1 to the marketplace and calls `receive_nft`. The base64 message contains the list price of 1,000 earth. The marketplace gives this listing its own ID, also `"1"`.

With a payment of 1,000 earth and a fee of 2%, the seller gets 980. The bank transfer and the transfer of the certificate to the buyer belong to the same transaction. Once it succeeds, the listing is gone. [Compare the sale with a payment of 400](https://cwscript.com/simulate/?scenario=nft-escrow&block=5&compare=1&a.bid=1000&p.bid=400). The lower payment fails and the buyer keeps the coins. The seller can then withdraw the certificate.

**A payment above the list price spends the full amount.** At 1,500 earth the seller gets 1,470 and the marketplace keeps 30. The buyer receives no change.

## Collection and fee rules

The [tests](../tests/compare.rs) adapt [`sell_nft`, `buy_nft` and `withdraw_fees`](https://github.com/disperze/cw-contracts/blob/4e714808835a7dc8af4c5868c3fcf93a69dbf893/contracts/nft-market/src/contract.rs). The marketplace also supports fee changes and paginated offer queries. It rejects zero prices, fees at or above 100%, zero proceeds and extra denominations. As in the original, a listing relies on the sending collection to honor transfers. Anyone can supply a collection address by calling from a different contract.

The local certificate implements only the CW721 operations needed for one token. Its `owner_of` query returns a single address and it has no approvals or metadata.

Adapted December 22, 2026 from [cw-dsp-nft-market](https://github.com/disperze/cw-contracts/tree/4e714808835a7dc8af4c5868c3fcf93a69dbf893/contracts/nft-market) by Giancarlos Salas. The repository contains both an [MIT license](LICENSE) and an [Apache notice](NOTICE). Both copyright lines are retained. The contact address is omitted.

The creator names the collection and becomes its minter. Each #mint assigns a token ID to an owner. Only that owner can transfer or burn the token. A burn frees the ID for reuse.

The #owner_of query returns the owner and token URI together. The example adds a query for the URI alone. This subset adapts contracts/examples/cw721-nft. It omits operator approvals, enumeration and receiver hooks, so it covers only part of CW721.

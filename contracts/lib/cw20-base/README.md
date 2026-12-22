The creator is the sole minter. Supply starts at zero. The minter can issue units with #mint. Holders can transfer or burn them. Amounts are decimal strings in JSON. The decimals field only affects display.

An approved spender uses #transfer_from. The transaction rolls back its allowance debit if the owner lacks tokens. The #send handler includes a binary message for the receiving contract.

This teaching subset follows the token example in contracts/examples/terraswap. It omits expiring approvals, account enumeration and marketing metadata. The allowance query returns the remaining amount directly. A client that expects the full CW20 schema needs an adapter.

An account raises a delegate’s limit with #increase_allowance or lowers it with #decrease_allowance. A reduction larger than the outstanding limit clears it. The limits have no expiry.

The child contract calls spend! with the authenticated sender as the delegate. A rejected spend leaves the previous limit intact. The print budget counts pages. The CW20 base uses the same helper before it transfers tokens.

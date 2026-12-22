The account that creates the contract becomes its first owner. The owner can nominate a replacement with #propose and withdraw that offer with #cancel. A new proposal replaces the old one.

The nominee calls #accept to take control. Until that transaction succeeds, the current owner keeps every permission. The meter below uses the inherited owner field to guard a reset.

The initializer takes an empty object. If a child replaces it, the child must set $state.owner.

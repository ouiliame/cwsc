# CW4 membership and change notifications

CW4 represents a group as a list of addresses with voting weights. A contract that follows the group can register a hook, an address that receives a message each time the administrator updates the list.

[Run the update](https://cwscript.com/simulate/?scenario=group-hooks) · [Group](src/Group.cws) · [Observer](src/WeightLog.cws) · [Messages](scenario.json)

## Historical weight and notifications

At the start of block 5 the two members have weights 11 and 6. The administrator changes 11 to 20, adds a new member with weight 5 and removes the member with weight 6. The current total becomes 25. A query for the start of that block still returns 17.

[Compare replacement weights of 20 and 0](https://cwscript.com/simulate/?scenario=group-hooks&block=5&compare=1&a.weight=20&p.weight=0). The current totals differ by 20, but the historical query returns 17 in both runs.

The observer receives three changes. Once the administrator removes the hook, removing another member changes the current total without adding to the log. In [the rollback test](../tests/compare.rs), a second hook points to a missing contract. Its failure undoes both the update and the first observer's write.

## CW4 message coverage

The port extends [MemberGroup](../../dao-dao/src/MemberGroup.cws) with `add_hook`, `remove_hook` and `hooks`. The replacement `update_members` sends the CW4 `member_changed_hook` payload. The local observer only accepts calls from its configured group. The storage keys and events differ from upstream. Use the public queries for comparisons.

Adapted December 22, 2026 from [cw4-group 1.1.2](https://github.com/CosmWasm/cw-plus/tree/d33824679d5b91ca0b4615a8dede7e0028947486/contracts/cw4-group) and its [`hooks_fire` test](https://github.com/CosmWasm/cw-plus/blob/d33824679d5b91ca0b4615a8dede7e0028947486/contracts/cw4-group/src/tests.rs). The package credits Ethan Frey. Copyright 2021,2022 Confio GmbH. [Apache-2.0](LICENSE) · [Notice](NOTICE)

# CWScript decision record template

Replace this title with the construct or compiler operation under review. Use the date the decision was made and the date this record was written. Leave the decision date pending during review.

- Record number and status (Proposed)
- Author, written date and discussion link
- Decision date, reviewer and link to the decision
- Affected language edition and CosmWasm target
- Related or superseded records

## Contract behavior

Describe who depends on this behavior. Give the smallest contract and input that distinguish the current rule from the proposed rule. Include the expected result on failure.

## Language rule

State the rule precisely enough to implement it. Explain the strongest alternative and the cost of choosing this rule instead.

## Compatibility and migration

Compare existing source and generated messages. Identify any stored bytes that would acquire a different meaning. Describe the change a client or operator must make before upgrading.

## Implementation tests

Identify the compiler revision and test that would demonstrate the rule. Record the actual results separately, including which environment executed the contract.

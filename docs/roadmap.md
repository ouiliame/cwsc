# Remaining compiler work

[Compiler status](../STATUS.md) lists the verified behavior and tests. Several parts of the language design still need implementation.

<a name="types-and-imports"></a>

## Type checking and import resolution

The compiler follows named type references from imported records and inherited declarations. A full module system still needs export checks, re-exports and general name resolution in expressions. Type checking still depends on Cargo, and some conversions rely on the surrounding expression. The [contract bindings](contract-bindings.md) cover explicit widening and checked arithmetic.

## Contract composition

[Inheritance and interface checks](inheritance.md) cover a single contract parent and multiple interfaces. Type alias expansion and checks for missing initialization of inherited fields remain open.

## External calls

The compiler can emit a bank transfer and selected Wasm messages. Chain-specific modules such as the Exchange example need bindings for their request and response types. The incomplete examples opt into placeholder output and produce warnings. New projects reject detected placeholders by default.

<a name="runtime-coverage"></a>

## Runtime test coverage

The [TerraSwap tests](terraswap.md) exercise nested replies, failed token transfers and cross-contract queries. The [meter comparison](../packages/compiler/tests/meter.test.ts) checks a migration with a compatible layout and a failed self-call with an error reply. Migration across incompatible storage layouts remains open. [CWSimulate](../packages/cwsimulate/README.md) exercises eight Wasm modules against a local host. A chain-specific VM test would also check the instruction set and gas limits of a particular deployment.

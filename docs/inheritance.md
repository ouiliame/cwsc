# Inheritance and interfaces

A contract can reuse another contract's code with `extends`. An interface lists messages a caller can rely on. The compiler checks those messages after it merges the contract with its ancestors.

```cws
interface Readable {
  query #count() -> U32
}

contract Meter implements Readable {
  state { count: U32 }

  #instantiate() { $state.count = 1; }

  fn step() -> U32 { return 1; }

  exec #advance() { $state.count += step(); }

  query #count() -> U32 { return $state.count; }
}

export contract Stride extends Meter {
  #instantiate() { $state.count = 10; }
  fn step() -> U32 { return 2; }
}
```

The compiler generates a single crate for `Stride`. A new instance starts at 10. The inherited `#advance` calls the child's `step()`, so the next `#count` query returns 12. The parent has no separate address.

The [executable example](../contracts/examples/lang-features/src/Inheritance.cws) also uses a map to track who called the inherited handler. The [behavior test](../packages/compiler/tests/behavior/tests/contracts.rs) checks the map through an authorized reset and inspects the event emitted by the parent.

<a name="selection-and-lookup"></a>

## Contract selection

The grammar permits a single contract parent and a comma-separated list of interfaces. An interface may extend several other interfaces.

Each file with a contract generates one crate. A single `export contract` selects it. Without an export the compiler chooses the only contract that no other contract in that file extends. Two independent children require an explicit choice. The parent can appear later in the file.

## Inherited imports

The CLI resolves relative imports in the file where the name occurs. This applies to aliases and to each link in an inheritance chain. The compiler resolves named types in inherited declarations relative to their source files. Distinct types that would share a Rust name need separate names. Export visibility checks remain open. The browser accepts a single source and the [bundled packages](../packages/registry/README.md).

<a name="overrides"></a>

## Declaration overrides

The compiler applies the oldest ancestor first and the selected child last. An override occupies the original declaration's position. A duplicate in one body is an error.

| Declaration | Match | Rule |
| --- | --- | --- |
| Storage | Field name | Items and maps share one namespace. A repeated field must keep its kind and types, including the map key. The storage key stays the same. |
| Error or event | Kind and name | A repeated declaration must preserve its field names, order and types. |
| Execute or query | Kind and name | The child replaces the body and signature. An execute and a query can have the same name. |
| Helper | Function name | The child's definition applies even inside inherited code. There is no overloading. |
| Reply | Outcome and handler name | Success and error handlers with the same name occupy separate slots. |
| Instantiate or migrate | Handler kind | Each has one slot. The most derived definition runs once. |
| Constant | Constant name | The child can replace an inherited literal constant. |
| Named type | Type name | Incompatible redeclarations are errors. Reuse of a type definition is preferable to repeating it. |

## Initializer overrides

The compiler has no implicit initializer chain or `super` call. A child that replaces `#instantiate` must set the parent fields that its handlers read without a fallback. Omitting the initializer inherits the parent's version. A missing storage value can still cause a load error at runtime.

The grammar has no override keyword. The compiler lets a child change a callable signature when all interface requirements still hold. Cargo checks whether existing callers still compile.

## Interface checks

A contract must satisfy the signatures from its own `implements` list and those of its ancestors. Each declared contract is concrete. A diamond of interfaces can share the same requirement. Conflicting requirements for one handler fail compilation. An extra handler is fine.

Interfaces declare instantiate, execute and query signatures. They supply no storage or executable defaults. An empty pair of braces on an interface signature is accepted for compatibility. A contract handler requires a body.

The checker compares handler kind and name, tuple versus named parameters, and every parameter in order. It checks names, types, optionality and the declared result. A query with a typed interface result needs an explicit return type. The generated implementation also binds that result to its Rust type before serialization. Entry points already return a Rust result, so the optional `!` marker adds no interface requirement.

- `limit?: U32` and `limit: U32?` agree. `Address` and `Addr` agree.
- Inline structs compare by their ordered fields. Named type references use their source names. The checker does not expand arbitrary aliases.
- The [interface fixture](../contracts/examples/lang-features/src/Interfaces.cws) shows a namespaced record such as `IfCw20.Coin`. The emitted Rust module contains the actual fields.
- Interfaces specify declarations. They make no guarantee about balances, authorization or the meaning of a returned value.

A missing message points to the interface in `implements`. A mismatched field points to the implementation parameter. A conflicting result points to the return type. Unknown names, wrong declaration kinds and cycles point at the reference. These errors prevent file output even when a project permits placeholders.

The [composition tests](../packages/compiler/tests/composition.test.ts) include rejected contracts and exact source positions. The [status table](../STATUS.md) lists the checks that run on cosmwasm-std 1.5.

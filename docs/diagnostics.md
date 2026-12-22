# Common compiler errors

`cwsc check` reports the file, line and column of a problem. Line and column numbers start at 1. The [diagnostic tests](../packages/compiler/tests/diagnostics.test.ts) pair each mistake below with a corrected program and check both versions with the compiler and the interpreter.

<a name="declarations"></a>

## Declaration errors

| Problem | Correction |
| --- | --- |
| `exec reset()` lacks the message prefix. | `exec #reset() {}` |
| `query read()` lacks the message prefix. | `query #read() { return 1; }` |
| The type of `n` is missing. | `exec #set(n: U32) {}` |
| Two parameters have the same name. | Each parameter needs a distinct name, as in `#set(n: U32, limit: U32)`. |
| A state field lacks a colon. | `state { total: U32 }` |
| Two fields share a storage name. | Each key has one declaration, even across separate state blocks. |
| Two execute handlers share a name. | The message name selects one handler. A second operation needs a different name. |
| A contract handler has no body. | A contract needs a block such as `exec #reset() {}`. An interface can declare the signature alone. |
| A parameter list runs into the body. | The closing `)` comes before `{`, as in `exec #set(n: U32) {}`. |

<a name="values-and-queries"></a>

## Query and expression errors

| Problem | Correction |
| --- | --- |
| An assignment ends at `=`. | `let n = 0;` |
| A query ends with `return;`. | The result belongs after `return`, as in `return 0;`. |
| A query ends with a bare expression. | `return $state.count;` |
| The query tries to read `$info.sender`. | Queries have no sender. A query can accept an address as a parameter, but that address proves nothing about the caller. |
| The query writes to `$state`. | An `exec` handler can make the change. The query can read the result. |
| The query emits an event. | An `exec` handler can emit the event as part of a transaction. |
| The query declares `Bool` and returns a `U32` count. | A count query declares `-> U32`. A Boolean query can return `$state.count > 0`. |
| A `U32` field receives `"1"`. | The integer literal is `1`. Quotes make it a string. |
| A literal exceeds the range of `U32`. | The largest `U32` is `4294967295`. A larger count needs a wider type. |
| The handler reads `$sender`. | `$info.sender` holds the sender in `#instantiate` and `exec`. |
| An execute handler reads `$data`. | The response arrives later in a `reply.success` handler. |

<a name="incomplete-output"></a>

## Incomplete Rust output

The compiler withholds the crate when it detects a translation it cannot finish. For example, a call to an external Wasm contract needs its address and an encoded request. A call to a chain module such as Exchange needs bindings for that chain.

The [status table](../STATUS.md#limits) explains the six historical examples that allow partial output. Cargo accepts a Rust `todo!()` expression even though reaching it would stop execution.

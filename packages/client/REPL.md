# Interactive contract sessions

2026-12-22 · `cwsc repl` · cosmwasm-std 1.5

The REPL runs CWScript on a local in-memory chain. With no filename, it loads [Counter](../../contracts/examples/counter/src/Counter.cws) and selects Alice as the sender. An expression such as `2 + 3 * 4` runs in an isolated query and returns `14`.

```sh
cwsc repl
```

A line such as `let factor = 3` makes `factor * 4` available on the next line. The interpreter evaluates earlier bindings again with each expression. The `clear` command drops them and leaves contract storage intact.

## A failed reset

Each line below is one command in the session.

```text
init {"count":7}
exec increment
query count
sender bob
exec reset {"count":0}
trace
state
```

The query returns 8. Bob's reset fails with `Unauthorized` because the owner is Alice. The trace shows the failed call. The state still holds `{"count":8,"owner":"alice"}`.

`init {}` creates a separate instance for Bob. The command `use contract0` returns to the first instance. The sender stays Bob until `sender alice` changes it.

## Other commands

| Command | Effect |
| --- | --- |
| `load Example.cws` | Loads a self-contained source into the session. The next `init` uses that code. |
| `handlers` | Lists the selected code's handlers and parameters. |
| `account [{"denom":"utest","amount":"20"}]` | Sets the current sender's balances. |
| `funds [{"denom":"utest","amount":"5"}]` | Attaches coins to the next initialization or execution. |
| `query {"count":{}}` | Sends the full JSON message. The shorthand is `query count`. |
| `block 15` | Advances one block and 15 seconds. |
| `help` | Shows the command list. |
| `quit` | Ends the session and discards its state. |

A pipe supplies one command per line. The CLI writes JSON results to standard output and errors to standard error. It continues after a rejected call and returns status 1 at the end if any command failed.

```sh
printf '%s\n' 'init {}' 'exec increment' 'query count' | cwsc repl
```

The [interpreter](../engine/README.md) runs self-contained sources. It has no filesystem import resolver or network connection. A local receipt describes simulated behavior. The [session tests](tests/repl.test.ts) check failure recovery and instance selection.

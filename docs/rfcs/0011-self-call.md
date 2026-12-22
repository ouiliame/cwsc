## Self-addressed execute messages

Record 0011 · Decision in source [2026-07-07](https://github.com/ouiliame/cwsc/commit/825a7e2bbb739f53d77bc44574a63e2cdf84016c) · Written 2026-12-22 · Reconstructed

The compiler translates `delegate_exec!` into a Wasm execute message addressed to this instance. The host invokes the recipient again with the instance as sender. This makes the new call subject to the same dispatch rules as a message from another contract.

A helper call would preserve the earlier sender and could return a value immediately. A self call instead costs a second message and requires a guard if the receiving handler should be private to the instance.

**Contract check.** Compare a direct call to `#record` with the queued call in [Route](https://github.com/ouiliame/cwsc/blob/HEAD/apps/web/src/content/cookbook/contracts/Route.cws). Only the second arrives from the instance. That example uses the equivalent `exec! $.#record()` spelling.

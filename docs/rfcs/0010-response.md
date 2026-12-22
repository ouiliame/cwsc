## Outgoing messages in the contract response

Record 0010 · Decision in source [2026-02-12](https://github.com/ouiliame/cwsc/commit/69a5fffa8597a49e9448aefa8673711f8687ad6d) · Written 2026-12-22 · Reconstructed

The generated handler collects outgoing operations in its response. An `exec!` bank send asks the host to transfer funds once the handler returns. A bank query needs its answer while the handler is still running.

Writing the response out by hand would make the timing more visible. The short call form looks like an ordinary function even though the bank can reject a send later. A local catch around construction cannot recover that later error.

**Contract check.** In the [refund example](https://github.com/ouiliame/cwsc/blob/HEAD/apps/web/src/content/cookbook/contracts/ReturnDesk.cws), compare the attached amount with the bank balance after the response has run. A query before the return would still see the attached coins.

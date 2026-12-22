## Storage defaults and decoding errors

Record 0016 · Decision in source [2026-12-22](https://github.com/ouiliame/cwsc/commit/6d0bc895857783fbf023c6e4953159064633a5e4) · Written 2026-12-22 · Reconstructed

The generator uses `may_load` for a storage read with a default. Missing bytes permit the fallback. A decoding error propagates to the caller. A saved zero remains a value.

Converting every read error into absence would make a layout mistake during migration look like a new account. Requiring every key to exist would instead force an initialization write for each account before its first query.

**Contract check.** Compare an unused key, a saved zero and invalid bytes in the [meter tests](https://github.com/ouiliame/cwsc/blob/HEAD/packages/compiler/tests/fixtures/meter.rs). Only an unused key should return the default.

## Reply handlers and numeric IDs

Record 0012 · Decision in source [2026-07-07](https://github.com/ouiliame/cwsc/commit/825a7e2bbb739f53d77bc44574a63e2cdf84016c) · Written 2026-12-22 · Reconstructed

A named reply annotation attaches a handler to a submessage. The generator assigns simple named handlers numeric IDs beginning at one in declaration order. The host returns the ID when the specified outcome occurs.

An author can supply explicit IDs instead. Mixing the two methods requires checking every route after a reorder. The July Replies fixture sent two messages with ID 1. Sending either message could select the same handler.

**Contract check.** Compare the IDs in the [July output](https://github.com/ouiliame/cwsc/blob/825a7e2bbb739f53d77bc44574a63e2cdf84016c/examples/lang-features/build/replies/src/lib.rs) with its dispatch arms. Then run the [recovery contract](https://github.com/ouiliame/cwsc/blob/HEAD/apps/web/src/content/cookbook/contracts/Recovery.cws) to distinguish a rejected child from a rejected parent.

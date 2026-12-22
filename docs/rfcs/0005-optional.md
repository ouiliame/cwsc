## Optional parameters and default values

Record 0005 · Decision in source [2023-11-20](https://github.com/ouiliame/cwsc/commit/74f0dd91ffc04e3ddf2a6f5ed6a03d3bbdc803da) · Written 2026-12-22 · Reconstructed

Counter can treat an omitted number as zero. Today a parameter written `start: U32?` generates a Rust option and `start ?? 7` supplies a default when the option is empty.

Using zero itself to mean “unspecified” would prevent a caller from explicitly starting at zero. An option preserves that distinction. Ordinary optional JSON fields still collapse an omitted field and an explicit null. A patch that needs a separate clear operation can give it a distinct message.

**Contract check.** Send `{}` and then `{"start":0}` to fresh instances of [InitialCount](https://github.com/ouiliame/cwsc/blob/HEAD/apps/web/src/content/cookbook/contracts/InitialCount.cws). The query results are 7 and 0. The first Counter also tried a second spelling for the fallback.

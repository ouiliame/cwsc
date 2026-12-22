## Storage keys across migrations

Record 0017 · Decision in source [2026-12-22](https://github.com/ouiliame/cwsc/commit/08f0fbfdc0f42f33983f5c47bb328ca5064356d1) · Written 2026-12-22 · Reconstructed

An explicit `@key` lets a field keep its physical name after a source rename. A read-only `@legacy` view can interpret bytes in the old representation before the migration replaces them.

Keeping both declarations writable would allow a later call to overwrite a converted value with the old encoding. Moving to a fresh key avoids that hazard but requires a separate decision about retaining old bytes.

**Contract check.** Inspect the [governance fixture](https://github.com/ouiliame/cwsc/blob/HEAD/packages/compiler/tests/fixtures/Governance.cws). Its migration checks the old contract identity before conversion. Test a second migration attempt after the version changes.

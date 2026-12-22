## Fallible functions and error propagation

Record 0013 · Decision in source [2026-07-07](https://github.com/ouiliame/cwsc/commit/825a7e2bbb739f53d77bc44574a63e2cdf84016c) · Written 2026-12-22 · Reconstructed

An exclamation mark on a helper name indicates a call that can fail. An unhandled failure propagates to the surrounding handler. A fallback such as `divide!(n, d) ?? 0` can supply a value instead. The [earlier error guide](https://github.com/ouiliame/cwscript-docs/blob/fd3901cfe43f69d3ce6de495d215905d4fb01b15/docs/lang/errors.mdx) described the shorthand before this generator implemented it.

Returning an explicit result at each call site would make every conversion visible. A fallback can hide the difference between a genuine zero and a failed calculation. Use it only when those results have the same meaning to the caller.

**Contract check.** Compare division by zero with a zero numerator in the [fraction query](https://github.com/ouiliame/cwsc/blob/HEAD/apps/web/src/content/cookbook/contracts/Fraction.cws). It deliberately lets the error through. This rule concerns a call made during the handler. A queued operation needs a reply policy.

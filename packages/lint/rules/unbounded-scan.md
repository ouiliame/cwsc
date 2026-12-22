# Storage scans without a limit

`cwsc lint` · `unbounded-scan` · 2026-12-22

`$state.voters.keys()` reads every key and builds a list in memory. The cost of a single query grows with the number of voters.

```cws
query #page(after: Addr?) {
  return $state.voters.keys(after, 20);
}
```

The next request can use the last key as its exclusive cursor. The rule checks `keys`, `values` and `range` on a map or a prefix when the limit is absent or literally `None`. It cannot prove an argument supplied by a caller stays small.

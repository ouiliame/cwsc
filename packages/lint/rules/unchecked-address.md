# Unchecked addresses

`cwsc lint` · `unchecked-address` · 2026-12-22

`Addr.unchecked(name)` wraps any string in an `Addr`. If two spellings represent the same account, a map keyed by the raw spelling can give that account two balances.

```cws
exec #register(name: String) {
  let account = Addr.validate!(name);
  $state.registered[account] = true;
}
```

The check covers direct calls to `Addr.unchecked`, including hardcoded test values. Validation checks the address format and normalization. Only the host supplies the actual sender in `$info.sender`.

# Discarded comparisons

`cwsc lint` · `discarded-comparison` · 2026-12-22

The statement `$info.sender == $state.owner;` evaluates a Boolean and throws away the answer. The next line runs regardless of who sent the message.

```cws
exec #reset() {
  if $info.sender != $state.owner { fail! "Owner only"; }
  $state.count = 0;
}
```

The rule checks comparison statements ending in a semicolon. It leaves branch conditions and returned values alone. An assignment such as `$state.open = true;` uses one equals sign.

# Division by zero

`cwsc lint` · `zero-divisor` · 2026-12-22

A ratio such as `amount / 0` can never return a quotient. A zero divisor also prevents a remainder operation from succeeding.

```cws
fn share!(amount: U32, parts: U32) -> U32 {
  if parts == 0 { fail! "No parts"; }
  return amount / parts;
}
```

The rule recognizes literal zero through parentheses, including `/=` and `%=` updates. A variable can still carry zero at runtime, so the helper checks `parts` before dividing.

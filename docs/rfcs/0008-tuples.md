## Tuple declarations and type arguments

Record 0008 · Decision in source [2023-12-07](https://github.com/ouiliame/cwsc/commit/d2a2c8c502499583c9f89d0354265c2192fa0b3f) · Written 2026-12-22 · Reconstructed

A tuple declaration puts its element types inside parentheses and brackets, as in `tuple Pair([Int, String]);`. This leaves the position just after the name available for generic parameters.

Using a single pair of brackets for both jobs would make the shorter form harder to distinguish from a parameter list. The declaration costs another delimiter pair. At construction the position of each field still matters.

**Contract check.** Compare `tuple Pair([Int, String]);` with `tuple Pair[%T]([%T, String]);` in the linked grammar change. In the second declaration the first occurrence of `%T` introduces a name and the second uses it.

# Contract ports

This directory is reserved for CWScript implementations of existing open-source contracts. A port should identify its upstream repository, revision and license, credit the authors and list the messages it implements.

Each port needs a runnable example and tests for the supported behavior. Chain-specific notes should identify the required bindings and distinguish local tests from execution on a particular network. The compiler targets `cosmwasm-std` 1.5.

[TerraSwap](../../docs/terraswap.md) illustrates how a transaction can exercise several generated contracts together.

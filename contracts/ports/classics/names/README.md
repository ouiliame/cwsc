# ICNS address records and primary names

A name service lets a sender look up a blockchain address by name. The Interchain Nameservice (ICNS) uses the first part of the address, called the Bech32 prefix, to distinguish destinations. For example, `alice.juno` and `alice.cosmos` can identify different destinations for the same name.

[Run the resolver](https://cwscript.com/simulate/?scenario=name-resolver) · [Resolver](src/Resolver.cws) · [Local registry](src/Directory.cws) · [Messages](scenario.json)

## Address lookup

The administrator sets the Juno record first and the Cosmos Hub record second. Send `{"address":{"name":"alice","bech32_prefix":"juno"}}` for the Juno address. Send `{"addresses":{"name":"alice"}}` for both records in prefix order. A missing record returns `{"address":""}`.

## Primary name and record removal

A reverse lookup starts with an address. When two names point to it, the most recently added name becomes the primary name. At step 6 the administrator adds `annex` for the Cosmos Hub address, so `primary_name` now returns `{"name":"annex"}`.

At [step 7](https://cwscript.com/simulate/?scenario=name-resolver&block=7) the resolver rejects removal of that record because the address would still have a name and no primary name. The administrator makes `alice` primary and removes `annex`. The Juno address has only one name. Removing it also clears the primary name.

## Resolver message coverage

The [comparison](../tests/compare.rs) sends the same JSON to ICNS and the port. It uses the addresses from the [ICNS query tests](https://github.com/icns-xyz/icns/blob/a8ff699de102e79b3c37f41a932c722d37cab36b/contracts/icns-resolver/src/tests/query.rs) and adapts the [removal cases](https://github.com/icns-xyz/icns/blob/a8ff699de102e79b3c37f41a932c722d37cab36b/contracts/icns-resolver/src/tests/remove_record.rs).

Only administrators can write records in the port. A local registry names the creator as the sole administrator. The port trusts the supplied prefix and requires the administrator to remove an existing record before replacing it. It keeps the `adr36_info` field for compatibility with ICNS administrator requests. It does not verify signatures or decode addresses.

The port omits ownership through a name token, registration, lists of names for an address and parsing of dotted names. Use separate name and prefix fields for lookups.

Adapted December 22, 2026 from [icns-resolver](https://github.com/icns-xyz/icns/tree/a8ff699de102e79b3c37f41a932c722d37cab36b/contracts/icns-resolver). The package credits mattverse and Supanat Potiwarakorn. Copyright 2022 mattverse. [Apache-2.0](LICENSE) · [Notice](NOTICE) with the contact address omitted.

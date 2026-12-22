# CWScript launch thread

## 1. CWScript

CWScript is a language for writing smart contracts for CosmWasm. It puts the message a caller sends next to the code that handles it. The compiler generates Rust for cosmwasm-std 1.5.

The tour opens with a TerraSwap trade you can change in your browser.

https://cwscript.com/tour/

![A factory press delivers an orange square. The increment handler adds one to the stored count.](cards/01-home-1200x630.webp)

## 2. Message handlers

A contract is a program that a blockchain runs when it receives a message. This notebook accepts a piece of text and saves it. Send another note and it replaces the first.

https://cwscript.com/tour/#notebook

![A worker delivers a single envelope. The set_note handler assigns its text to the stored note.](cards/02-messages-1200x630.webp)

## 3. Storage maps

A shared notebook has one value for everybody. A visitor log needs a count for each person. The contract uses the sender’s address as a key, so Alice can check in without changing Bob’s count.

https://cwscript.com/tour/#visits

![An archivist tends a single drawer inside a vault. The check_in handler adds a visit under the sender’s address.](cards/03-state-1200x630.webp)

## 4. Queries

A query reads a value without changing it. Here the stored reading is 7. Ask if it’s above 5 and the answer is true. Change the limit to 7 and the same query returns false.

https://cwscript.com/tour/#reading

![A telescope inspects a square. The above query compares the reading with a limit using a strict greater-than sign.](cards/04-query-1200x630.webp)

## 5. Optional parameters

An omitted limit and a limit of zero can mean different things. This contract uses 10 when the caller leaves the field out. If the caller supplies zero, the contract keeps zero.

https://cwscript.com/tour/#limit

![Inspectors measure a square. The initializer records whether the caller supplied a limit.](cards/05-types-1200x630.webp)

## 6. Owner permissions

The counter accepts an increment from anyone. For a reset, it compares the sender with the owner. Bob’s reset fails. Switch to Alice, who owns the counter, and the same message succeeds.

https://cwscript.com/tour/#counter

![A square stands still in a wind tunnel. The reset handler rejects a sender who is not the owner.](cards/06-tests-1200x630.webp)

## 7. Contract calls

One contract can ask another to make a change. Remote queues an increment for Tally. After the call finishes, ask Remote for the count. It gets the answer from Tally, where the number lives.

https://cwscript.com/tour/#remote

![A train carries the square to its destination. Remote sends a serialized increment message to Tally.](cards/07-playground-1200x630.webp)

## 8. CWScript and Rust

Tally takes 12 nonblank lines in CWScript and 41 in the handwritten Rust version. Both return the same counts in the test. The comparison includes the generated Rust and the cases where writing Rust directly gives you more control.

https://cwscript.com/rust/

![Workers secure one square in a large crate. The count query reads a 32-bit unsigned integer.](cards/08-compiler-1200x630.webp)

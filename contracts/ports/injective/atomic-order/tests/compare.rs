#![cfg(test)]
pub use atomic_order_example::{contract, helpers, msg};
#[path = "../build/upstream/contracts/atomic-order-example/src/tests.rs"]
mod original;
#[path = "../build/translated.rs"]
mod translated;
mod port;

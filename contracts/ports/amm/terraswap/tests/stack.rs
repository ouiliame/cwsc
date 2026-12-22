// SPDX-License-Identifier: Apache-2.0
#[test]
fn all_cwscript_contracts() {
    use super::contract as original;
    use generated::terraswap_router::contract as port;
    let expected = super::transactions::swap(Box::new(ContractWrapper::new(
        original::execute,
        original::instantiate,
        original::query,
    )));
    let actual = swap(Box::new(ContractWrapper::new(
        port::execute,
        port::instantiate,
        port::query,
    )));
    assert_eq!(actual, expected);
    assert_eq!(actual.0.u128(), 992);
}

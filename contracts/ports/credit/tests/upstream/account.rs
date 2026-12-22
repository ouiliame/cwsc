// SPDX-License-Identifier: GPL-3.0-or-later
// Preserve the Mars mocks for the other dependencies. The port stores ownership
// in the manager, so read the account_id event instead of the NFT's token_id.
fn create_port_account(env: &mut MockEnv, user: &Addr) -> String {
    use cw_multi_test::{ContractWrapper, Executor};
    use port_manager::mars_credit_manager::{contract, msg};
    let config = env.query_config();
    let id = env.app.store_code(Box::new(ContractWrapper::new(
        contract::execute,
        contract::instantiate,
        contract::query,
    )));
    env.rover = env
        .app
        .instantiate_contract(
            id,
            user.clone(),
            &msg::InstantiateMsg {
                red_bank: config.red_bank,
                params: config.params,
            },
            &[],
            "manager",
            None,
        )
        .unwrap();
    let res = env
        .app
        .execute_contract(
            user.clone(),
            env.rover.clone(),
            &mars_types::credit_manager::ExecuteMsg::CreateCreditAccount(
                mars_types::health::AccountKind::Default,
            ),
            &[],
        )
        .unwrap();
    res.events
        .iter()
        .flat_map(|e| &e.attributes)
        .find(|a| a.key == "account_id")
        .unwrap()
        .value
        .clone()
}

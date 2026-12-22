// SPDX-License-Identifier: GPL-3.0-or-later
// Substitute only the contract addresses used by the Mars test fixtures.
fn install_port(env: &mut MockEnv) {
    use cw_multi_test::{ContractWrapper, Executor};
    use port_bank::mars_red_bank as bank;
    use port_oracle::mars_oracle as oracle;
    use port_params::mars_params as params;
    let target_health_factor = env
        .app
        .wrap()
        .query_wasm_smart(
            &env.params.contract_addr,
            &mars_types::params::QueryMsg::TargetHealthFactor {},
        )
        .unwrap();
    let owner = env.owner.to_string();

    macro_rules! install {
        ($module:ident, $msg:expr) => {{
            let id = env.app.store_code(Box::new(ContractWrapper::new(
                $module::contract::execute,
                $module::contract::instantiate,
                $module::contract::query,
            )));
            env.app
                .instantiate_contract(id, env.owner.clone(), &$msg, &[], stringify!($module), None)
                .unwrap()
        }};
    }
    env.params.contract_addr = install!(
        params,
        params::msg::InstantiateMsg {
            owner: owner.clone(),
            target_health_factor,
        }
    );
    env.oracle.contract_addr = install!(
        oracle,
        oracle::msg::InstantiateMsg {
            owner: owner.clone(),
            base_denom: "uquote".into(),
        }
    );
    env.red_bank.contract_addr = install!(
        bank,
        bank::msg::InstantiateMsg {
            owner,
            params: env.params.contract_addr.to_string(),
            oracle: env.oracle.contract_addr.to_string(),
            rewards_collector: env.rewards_collector.contract_addr.to_string(),
        }
    );
}

use cosmwasm_std::Coin;

#[test]
fn compare_wallet_repayments() {
    fn run(port: bool) -> (UserDebtResponse, UserCollateralResponse, Market, Vec<Coin>) {
        let mut env = MockEnvBuilder::new(None, Addr::unchecked("owner"))
            .base_denom("uquote")
            .build();
        if port {
            install_port(&mut env);
        }
        let bank = env.red_bank.clone();
        let params = env.params.clone();
        let oracle = env.oracle.clone();
        let alice = Addr::unchecked("alice");
        let denom = "uosmo";
        env.fund_account(&alice, &[coin(12_000, denom)]);
        let (market, asset) =
            default_asset_params_with(denom, Decimal::percent(70), Decimal::percent(80));
        bank.init_asset(&mut env, denom, market);
        params.init_params(&mut env, asset);
        bank.deposit(&mut env, &alice, coin(10_000, denom)).unwrap();
        // No price source yet. There is no debt to value.
        bank.withdraw(&mut env, &alice, denom, Some(Uint128::new(2_000)))
            .unwrap();
        oracle.set_price_source_fixed(&mut env, denom, Decimal::one());
        bank.borrow(&mut env, &alice, denom, 3_000).unwrap();
        assert!(bank.withdraw(&mut env, &alice, denom, None).is_err());
        env.increment_by_time(15_768_000);
        bank.repay(&mut env, &alice, coin(1_000, denom)).unwrap();
        let partial = bank.query_user_debt(&mut env, &alice, denom);
        assert!(partial.amount.u128() > 2_000);
        bank.repay(&mut env, &alice, coin(4_000, denom)).unwrap();
        assert!(bank
            .query_user_debt(&mut env, &alice, denom)
            .amount
            .is_zero());
        (
            partial,
            bank.query_user_collateral(&mut env, &alice, denom),
            bank.query_market(&mut env, denom),
            env.app.wrap().query_all_balances(&alice).unwrap(),
        )
    }
    let original = run(false);
    assert_eq!(run(true), original);
}

// Repeat the gallery's bank operations as a wallet on both implementations.
// The real manager has privileged borrowing, so it must not stand in for a wallet.
#[test]
fn compare_half_year_settlements() {
    fn run(
        port: bool,
        price: u64,
        payment: u128,
    ) -> (Market, UserDebtResponse, Vec<Coin>, Vec<Coin>, Decimal) {
        let mut env = MockEnvBuilder::new(None, Addr::unchecked("owner"))
            .base_denom("uquote")
            .target_health_factor(Decimal::percent(120))
            .build();
        if port {
            install_port(&mut env);
        }
        let bank = env.red_bank.clone();
        let oracle = env.oracle.clone();
        let params = env.params.clone();
        let alice = Addr::unchecked("alice");
        let bob = Addr::unchecked("bob");
        let lender = Addr::unchecked("lender");
        env.fund_account(&alice, &[coin(1000, "uosmo")]);
        env.fund_account(&lender, &[coin(12000, "uusdc")]);
        env.fund_account(&bob, &[coin(7000, "uusdc")]);
        for (denom, ltv, threshold, initial) in [("uosmo", 70, 80, 1000), ("uusdc", 90, 95, 100)] {
            let (mut market, mut asset) = default_asset_params_with(
                denom,
                Decimal::percent(ltv),
                Decimal::percent(threshold),
            );
            market.interest_rate_model = Some(InterestRateModel {
                optimal_utilization_rate: Decimal::percent(80),
                base: Decimal::zero(),
                slope_1: Decimal::percent(7),
                slope_2: Decimal::percent(45),
            });
            asset.red_bank.borrow_enabled = denom == "uusdc";
            bank.init_asset(&mut env, denom, market);
            params.init_params(&mut env, asset);
            oracle.set_price_source_fixed(&mut env, denom, Decimal::percent(initial));
        }
        bank.deposit(&mut env, &lender, coin(12000, "uusdc"))
            .unwrap();
        bank.deposit(&mut env, &alice, coin(1000, "uosmo")).unwrap();
        bank.borrow(&mut env, &alice, "uusdc", 6000).unwrap();
        assert!(bank.borrow(&mut env, &alice, "uusdc", 1100).is_err());
        env.increment_by_time(15_768_000);
        oracle.set_price_source_fixed(&mut env, "uosmo", Decimal::percent(price * 100));
        assert_eq!(
            bank.query_user_debt(&mut env, &alice, "uusdc")
                .amount
                .u128(),
            6132
        );
        bank.liquidate(&mut env, &bob, &alice, "uosmo", &[coin(payment, "uusdc")])
            .unwrap();
        bank.withdraw(&mut env, &bob, "uosmo", None).unwrap();
        (
            bank.query_market(&mut env, "uusdc"),
            bank.query_user_debt(&mut env, &alice, "uusdc"),
            env.app.wrap().query_all_balances(&bob).unwrap(),
            env.app
                .wrap()
                .query_all_balances(&bank.contract_addr)
                .unwrap(),
            liq_threshold_hf(&bank.query_user_position(&mut env, &alice)),
        )
    }
    for (price, payment, remaining) in [(7, 6500, 639), (6, 5500, 633)] {
        let reference = run(false, price, payment);
        assert_eq!(reference.1.amount.u128(), remaining);
        assert_eq!(run(true, price, payment), reference);
    }
}

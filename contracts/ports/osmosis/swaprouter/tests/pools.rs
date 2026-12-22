// Copyright 2021 Osmosis Foundation Ltd. Apache-2.0.
// Adapted pool fixtures from tests/test_env.rs at the revision in prepare.sh.
// The mock pays a fixed quote per hop. It does not model a live AMM.
use anyhow::{bail, ensure, Result};
use cosmwasm_std::*;
use cw_multi_test::{AppResponse, CosmosRouter, Stargate};
use osmosis_std::types::osmosis::{
    poolmanager::v1beta1::{
        MsgSwapExactAmountIn, MsgSwapExactAmountInResponse, TotalPoolLiquidityRequest,
    },
    twap::v1beta1::ArithmeticTwapRequest,
};
use prost::Message;
use schemars::JsonSchema;
use serde::de::DeserializeOwned;
use serde_json::json;
use std::fmt::Debug;

pub struct Pools;

pub fn liquidity(id: u64) -> Vec<Coin> {
    let (a, b, n) = match id {
        1 => ("uion", "uosmo", 100_000_000),
        2 => ("uatom", "uosmo", 200_000_000),
        3 => ("uatom", "uion", 100_000_000),
        _ => panic!("unexpected pool in fixture"),
    };
    vec![coin(100_000_000, a), coin(n, b)]
}

fn rate(id: u64, input: &str, output: &str) -> Result<Decimal> {
    let coins = liquidity(id);
    let reserve = |name| coins.iter().find(|c| c.denom == name).map(|c| c.amount);
    match (reserve(input), reserve(output)) {
        (Some(a), Some(b)) if input != output => Ok(Decimal::from_ratio(b, a)),
        _ => bail!("invalid pair"),
    }
}

impl Stargate for Pools {
    fn query(
        &self,
        _: &dyn Api,
        _: &dyn Storage,
        _: &dyn Querier,
        block: &BlockInfo,
        path: String,
        data: Binary,
    ) -> Result<Binary> {
        match path.as_str() {
            "/osmosis.poolmanager.v1beta1.Query/TotalPoolLiquidity" => {
                let req = TotalPoolLiquidityRequest::decode(data.as_slice())?;
                ensure!((1..=3).contains(&req.pool_id), "unknown pool");
                Ok(to_json_binary(
                    &json!({"liquidity": liquidity(req.pool_id)}),
                )?)
            }
            "/osmosis.twap.v1beta1.Query/ArithmeticTwap" => {
                let req = ArithmeticTwapRequest::decode(data.as_slice())?;
                let end = req.end_time.unwrap().seconds;
                assert_eq!(end, block.time.seconds() as i64);
                assert!(matches!(end - req.start_time.unwrap().seconds, 1 | 3600));
                let price = rate(req.pool_id, &req.base_asset, &req.quote_asset)?;
                Ok(to_json_binary(&json!({"arithmetic_twap":price}))?)
            }
            _ => bail!("unexpected query {path}"),
        }
    }

    fn execute<E, Q>(
        &self,
        api: &dyn Api,
        storage: &mut dyn Storage,
        router: &dyn CosmosRouter<ExecC = E, QueryC = Q>,
        block: &BlockInfo,
        sender: Addr,
        type_url: String,
        value: Binary,
    ) -> Result<AppResponse>
    where
        E: Debug + Clone + PartialEq + JsonSchema + DeserializeOwned + 'static,
        Q: CustomQuery + DeserializeOwned + 'static,
    {
        assert_eq!(
            type_url,
            "/osmosis.poolmanager.v1beta1.MsgSwapExactAmountIn"
        );
        let swap = MsgSwapExactAmountIn::decode(value.as_slice())?;
        assert_eq!(swap.sender, sender.as_str());
        let input = swap.token_in.unwrap();
        let mut payment = coin(input.amount.parse()?, input.denom);
        for hop in &swap.routes {
            let pool = Addr::unchecked(format!("pool{}", hop.pool_id));
            let output = payment.amount * rate(hop.pool_id, &payment.denom, &hop.token_out_denom)?;
            let mut send = |from: Addr, to: &Addr, funds| {
                router.execute(
                    api,
                    storage,
                    block,
                    from,
                    BankMsg::Send {
                        to_address: to.to_string(),
                        amount: vec![funds],
                    }
                    .into(),
                )
            };
            send(sender.clone(), &pool, payment)?;
            payment = Coin::new(output.u128(), &hop.token_out_denom);
            send(pool, &sender, payment.clone())?;
        }
        // Deliberately fail after the bank transfers so the test exercises rollback.
        let min: Uint128 = swap.token_out_min_amount.parse()?;
        ensure!(
            payment.amount >= min,
            "calculated amount is lesser than min amount"
        );
        let reply = MsgSwapExactAmountInResponse {
            token_out_amount: payment.amount.to_string(),
        };
        Ok(AppResponse {
            events: vec![Event::new("mock_pool").add_attribute("minimum", min)],
            data: Some(reply.encode_to_vec().into()),
        })
    }
}

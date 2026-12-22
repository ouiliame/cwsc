// Test-only conversion for the upstream suite's typed error assertions.
// cw-multi-test serializes the upstream messages directly into generated handlers.
use crate::ContractError;
use cosmwasm_std::{DepsMut, Env, MessageInfo, Response, StdError};
use cw_utils::PaymentError;
pub use generated::{instantiate, migrate, query};
use prediction::prediction::{
    contract as generated, error::ContractError as Port, msg::ExecuteMsg,
};

macro_rules! convert {
    ($error:expr, $($variant:ident { $($field:ident),* }),+ $(,)?) => {
        match $error {
            $(Port::$variant { $($field),* } => ContractError::$variant { $($field),* },)+
            Port::StdError(StdError::GenericErr { msg, .. }) if msg == "No funds sent" =>
                ContractError::Payment(PaymentError::NoFunds {}),
            Port::StdError(StdError::GenericErr { msg, .. })
                if msg.starts_with("Must send reserve token '") && msg.ends_with('\'') =>
                ContractError::Payment(PaymentError::MissingDenom(
                    msg.trim_start_matches("Must send reserve token '").trim_end_matches('\'').into()
                )),
            Port::StdError(err) => ContractError::Std(err),
        }
    };
}

pub fn execute(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    msg: ExecuteMsg,
) -> Result<Response, ContractError> {
    generated::execute(deps, env, info, msg).map_err(|err| {
        convert!(
            err,
            Unauthorized {},
            Paused {},
            NotPaused {},
            WrongEpoch { epoch },
            RoundNotBettable { epoch },
            BetTooSmall { min },
            AlreadyBet { epoch },
            GenesisStartDone {},
            GenesisStartNotDone {},
            GenesisLockDone {},
            GenesisLockNotDone {},
            LockWindow { epoch, from, to },
            CloseWindow { epoch, from, to },
            BadRoundState { epoch },
            InvalidPrice {},
            StalePrice {
                publish_time,
                block_time
            },
            NoBet { epoch },
            AlreadyClaimed { epoch },
            NotClaimable { epoch },
            NothingToClaim {},
            InvalidConfig { reason },
            NoPendingAdmin {},
        )
    })
}

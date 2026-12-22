use cosmwasm_std::from_json;
use cosmwasm_std::testing::{mock_dependencies, mock_env, mock_info};

mod written;

#[cfg(feature = "test-tally")]
#[test]
fn tally() {
    use tally::tally::contract as generated;
    macro_rules! check {
        ($c:ident) => {{
            let mut d = mock_dependencies();
            let actor = mock_info("alice", &[]);
            $c::instantiate(
                d.as_mut(),
                mock_env(),
                actor.clone(),
                from_json(b"{}").unwrap(),
            )
            .unwrap();
            for expected in 0..=2 {
                if expected != 0 {
                    $c::execute(
                        d.as_mut(),
                        mock_env(),
                        actor.clone(),
                        from_json(br#"{"increment":{}}"#).unwrap(),
                    )
                    .unwrap();
                }
                let answer = $c::query(
                    d.as_ref(),
                    mock_env(),
                    from_json(br#"{"count":{}}"#).unwrap(),
                )
                .unwrap();
                assert_eq!(answer.as_slice(), expected.to_string().as_bytes());
            }
        }};
    }
    check!(generated);
    check!(written);
}

#[cfg(feature = "test-reading")]
#[test]
fn reading() {
    use reading::reading::contract as generated;
    macro_rules! check {
        ($c:ident) => {{
            let mut d = mock_dependencies();
            $c::instantiate(
                d.as_mut(),
                mock_env(),
                mock_info("alice", &[]),
                from_json(br#"{"initial":7}"#).unwrap(),
            )
            .unwrap();
            for limit in [5, 7, 8] {
                let msg = format!(r#"{{"above":{{"limit":{limit}}}}}"#);
                let answer =
                    $c::query(d.as_ref(), mock_env(), from_json(msg.as_bytes()).unwrap()).unwrap();
                assert_eq!(answer.as_slice(), (7 > limit).to_string().as_bytes());
            }
        }};
    }
    check!(generated);
    check!(written);
}

# SPDX-License-Identifier: GPL-3.0-only
"""Extract whole named tests from the pinned Astroport archive for both backends."""
import hashlib
import re
import tarfile
from pathlib import Path
from urllib.request import urlopen

commit = "e5193b3903f01324424395022126d4e66258f887"
checksum = "e6fa708e0a781e31ca46b466244b6a8351e7d43121081786cf0710dab9a22d9b"
build = Path(__file__).resolve().parents[1] / "build"
build.mkdir(exist_ok=True)
archive = build / "astroport.tar.gz"
if not archive.exists():
    with urlopen(f"https://codeload.github.com/astroport-fi/astroport-core/tar.gz/{commit}") as stream:
        data = stream.read()
    if hashlib.sha256(data).hexdigest() != checksum:
        raise ValueError("Unexpected upstream checksum")
    archive.write_bytes(data)
if hashlib.sha256(archive.read_bytes()).hexdigest() != checksum:
    raise ValueError("Unexpected upstream checksum")

with tarfile.open(archive) as source:
    for member in source:
        member.name = member.name.partition("/")[2]
        if member.name and member.isfile():
            source.extract(member, build / "upstream", filter="data")

contracts = build / "upstream/contracts"


def case(text, name):
    match = re.search(r"^#\[test\]\nfn " + name + r"\(\) \{.*?^\}", text, re.M | re.S)
    if not match:
        raise ValueError(name)
    return match.group() + "\n"


for pair in ("pair", "pair_stable"):
    text = (contracts / pair / "src/testing.rs").read_text()
    start = text.index("#[derive(Clone, PartialEq, Message)]")
    helper = text[start:text.index("#[test]", start)]
    tests = ["test_query_pool", "test_query_share", "test_max_spread"]
    if pair == "pair":
        tests.append("compute_swap_rounding")
    (build / f"{pair}_tests.rs").write_text(helper + "".join(case(text, name) for name in tests))

for target, filename, tests in [
    ("factory", "integration.rs", ["proper_initialization", "update_config", "test_create_permissioned_pair"]),
    ("router", "router_integration.rs", ["router_does_not_enforce_spread_assertion"]),
]:
    path = contracts / target / "tests"
    text = (path / filename).read_text()
    header = text[text.index("\n") + 1:text.index("#[test]")]
    header = header.replace("mod factory_helper;", "").replace("crate::factory_helper", "self::factory_helper")
    helper = (path / "factory_helper.rs").read_text().split("\n", 1)[1]
    body = header + "\nmod factory_helper {\n" + helper + "\n}\n" + "".join(case(text, name) for name in tests)
    (build / f"{target}_original.rs").write_text(body)
    # Preserve the native Rust fixtures and assertions. Only change the
    # contract under test and its concrete error type in the second copy.
    body = body.replace(f"astroport_{target}::", f"astro_{target}::astro_{target}::")
    # Generated errors lack PartialEq. Require the same concrete variant.
    if target == "factory":
        body = body.replace("assert_eq!(\n        err.downcast::<ContractError>().unwrap(),\n        ContractError::Unauthorized {}\n    );",
                            "assert!(matches!(err.downcast::<ContractError>().unwrap(), ContractError::Unauthorized {}));")
    (build / f"{target}_port.rs").write_text(body)

suite = (contracts / "tokenomics/incentives/tests/incentives_integration_tests.rs").read_text()
stake = case(suite, "test_stake_unstake").replace("TestAddr::new", "Addr::unchecked")
(build / "staking_original.rs").write_text(stake)
# Assert the variant and both amounts separately on the generated error.
start = stake.index("    assert_eq!(\n        err.downcast::<ContractError>")
end = stake.index("    // Unstake half", start)
(build / "staking_port.rs").write_text(stake[:start] + """
    match err.downcast::<ContractError>().unwrap() {
        ContractError::AmountExceedsBalance { available, withdraw_amount } => {
            assert_eq!(available, initial_lp_balance);
            assert_eq!(withdraw_amount, initial_lp_balance + Uint128::one());
        }
        error => panic!("Unexpected error {error:?}"),
    }
""" + stake[end:])

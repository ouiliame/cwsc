# SPDX-License-Identifier: Apache-2.0
"""Replay the Terra router suite locally, then substitute the whole CWScript stack."""
from pathlib import Path
import hashlib
import re
import shutil
import tarfile
from urllib.request import urlopen

root = Path(__file__).resolve().parents[1]
build = root / "build"
router = root.parents[1] / "terra/terraswap-router"
(build / "router/src").mkdir(parents=True, exist_ok=True)
for file in ("cwsproject.json", "src/TerraswapRouter.cws"):
    shutil.copyfile(router / file, build / "router" / file)

rev = "0765e9144ebf20da97387a20c9f87d754dc17a34"
checksum = "9837540faf31c2ace6538451a7ca5011d291d1ab65f8aeec65232f2d7f9aa632"
archive = build / f"{rev}.tar.gz"
if not archive.exists():
    with urlopen(f"https://codeload.github.com/terraswap/terraswap/tar.gz/{rev}") as stream:
        data = stream.read()
    if hashlib.sha256(data).hexdigest() != checksum:
        raise ValueError("Unexpected archive checksum")
    archive.write_bytes(data)
if hashlib.sha256(archive.read_bytes()).hexdigest() != checksum:
    raise ValueError("Unexpected archive checksum")
with tarfile.open(archive) as source:
    for member in source:
        member.name = member.name.partition("/")[2]
        if member.name and member.isfile():
            source.extract(member, build / "upstream", filter="data")

contracts = build / "upstream/contracts"
src = contracts / "terraswap_router/src"
tests = build / "tests"
tests.mkdir(exist_ok=True)


def case(text, name):
    match = re.search(r"^#\[test\]\nfn " + name + r"\(\) \{.*?^\}", text, re.M | re.S)
    if not match:
        raise ValueError(name)
    return match.group() + "\n"


# Keep the existing byte-level comparisons in one place. Exclude the
# unrelated ticket contract and point the paths at this test build.
suite = (router / "tests/compare.rs").read_text().split('#[path = "../../ticket-denom/')[0]
suite = suite.replace("../build/", "../")
(tests / "compare.rs").write_text(suite + '\nmod combined;\n#[path = "../../tests/pair.rs"] mod pair;\n#[path = "../../tests/liquidity.rs"] mod liquidity;\n')
original = (src / "testing/tests.rs").read_text()
(build / "port_tests.rs").write_text(original.replace("use crate::contract::", "use crate::port::"))
(build / "validation.rs").write_text(case((src / "contract.rs").read_text(), "test_invalid_operations"))

# Run the identical native -> CW20 -> native transaction a third time,
# with the generated factory, pair and token as well as the generated router.
tx = (router / "tests/transactions.rs").read_text().replace("fn swap(", "pub fn swap(", 1)
(tests / "transactions.rs").write_text(tx)
stack = tx[:tx.index("#[test]")]
for name in ("factory", "pair", "token"):
    stack = stack.replace(f"terraswap_{name}::contract", f"route_{name}::route_{name}::contract")
(tests / "combined.rs").write_text(stack + '\ninclude!("../../tests/stack.rs");\n')

pair_tests = (contracts / "terraswap_pair/src/testing.rs").read_text()
names = ["test_assert_deadline_with_" + c for c in ("normal", "expired", "same", "none")]
names += ["test_max_spread", "test_max_spread_with_diff_decimal",
          "test_assert_minimum_assets_with_equals", "test_assert_minimum_assets_with_normal"]
(build / "pair_tests.rs").write_text("".join(case(pair_tests, name) for name in names))
cases = (build / "pair_tests.rs").read_text()
assert cases.count("assert_eq!(err, ContractError::ExpiredDeadline {})") == 2
for version in ("original", "port"):
    # Generated errors lack PartialEq and the upstream enum is private.
    check = 'assert_eq!(format!("{err:?}"), "ExpiredDeadline")' if version == "original" else 'assert!(matches!(err, ContractError::ExpiredDeadline {}))'
    (build / f"{version}_pair.rs").write_text(cases.replace("assert_eq!(err, ContractError::ExpiredDeadline {})", check))

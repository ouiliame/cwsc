# SPDX-License-Identifier: GPL-3.0-or-later
"""Re-run selected Mars tests unchanged apart from contract setup, in a disposable archive."""
from pathlib import Path
import subprocess

here = Path(__file__).resolve().parent
cases = {
    "red-bank": {
        "test_liquidate": [
            "target_health_factor_reached_after_max_debt_repayed",
            "debt_amt_adjusted_to_total_debt_then_refund",
            "debt_amt_adjusted_to_max_allowed_by_requested_coin",
            "debt_amt_no_adjustment_with_different_recipient",
            "same_asset_for_debt_and_collateral_with_refund",
            "mdr_negative",
        ]
    },
    "credit-manager": {
        "test_deposit": ["deposit_nothing", "deposit_success"],
        "test_withdraw": ["withdraw_success", "withdraw_account_balance"],
    },
}

for package, modules in cases.items():
    root = Path("contracts") / package
    dependencies = {"manager": "credit-manager"} if package == "credit-manager" else {
        "bank": "red-bank", "oracle": "oracle", "params": "params",
    }
    with (root / "Cargo.toml").open("a") as manifest:
        for alias, name in dependencies.items():
            path = Path("../../..") / f"mars-{name}"
            manifest.write(f'\n[dev-dependencies.port_{alias}]\npackage = "mars-{name}"\n'
                           f'path = "{path.as_posix()}"\nfeatures = ["library"]\n')
    for module, names in modules.items():
        path = root / "tests/tests" / f"{module}.rs"
        src = path.read_text()
        for case in names:
            function = f"fn {case}() {{"
            assert src.count(function) == 1
            start = src.index(function)
            end = src.index("\n}", start)
            body = src[start:end]
            if package == "red-bank":
                setup = ".build();"
                port = setup + "\n    install_port(&mut mock_env);"
                helper = "bank.rs"
            else:
                setup = "mock.create_credit_account(&user).unwrap()"
                port = "create_port_account(&mut mock, &user)"
                helper = "account.rs"
            assert body.count(setup) == 1
            src = src[:start] + body.replace(setup, port) + src[end:]
        path.write_text(src + "\n" + (here / helper).read_text())

for package, modules in cases.items():
    names = [f"tests::{module}::{case}" for module, tests in modules.items() for case in tests]
    if package == "red-bank":
        names.append("tests::test_liquidate::compare_half_year_settlements")
        names.append("tests::test_liquidate::compare_wallet_repayments")
    result = subprocess.run(
        ["cargo", "test", "--offline", "-p", f"mars-{package}@2.1.0",
         "--test", "all_tests", "--", "--exact", *names],
        text=True, stdout=subprocess.PIPE,
    )
    print(result.stdout, flush=True)
    result.check_returncode()
    for name in names:
        if f"test {name} ... ok" not in result.stdout:
            raise SystemExit(f"Missing comparison: {name}")

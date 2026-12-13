# Copyright (c) 2026 Flisk Landscape contributors
# SPDX-License-Identifier: MIT
"""Regression checks for the contributor-facing Make test targets."""

import shutil
import subprocess
from pathlib import Path

import pytest


REPOSITORY_ROOT = Path(__file__).resolve().parents[1]
TS_TEST = "cd cli && npm test"
PYTHON_TEST = "pytest tests/ -v --tb=short"
SHELL_CHECKS = [
    "npm run check:shell",
    "shellcheck -S error $(git ls-files '*.sh')",
    "npm run check:static",
    "npm run test:scripts",
]


def dry_run(target: str) -> list[str]:
    """Return the commands Make would execute for a target."""
    result = subprocess.run(
        ["make", "--dry-run", target],
        cwd=REPOSITORY_ROOT,
        check=True,
        capture_output=True,
        text=True,
    )
    return [line.rstrip() for line in result.stdout.splitlines()]


def test_focused_targets_use_the_expected_test_runners() -> None:
    assert dry_run("test-ts") == [TS_TEST]
    assert dry_run("test-python") == [PYTHON_TEST]
    assert dry_run("test-shell") == SHELL_CHECKS


def test_comprehensive_target_runs_each_focused_check() -> None:
    assert dry_run("test") == [TS_TEST, PYTHON_TEST, *SHELL_CHECKS]


@pytest.mark.parametrize("script_count", [0, 1, 2])
def test_check_shell_checks_each_verification_script(tmp_path: Path, script_count: int) -> None:
    scripts = tmp_path / "scripts"
    scripts.mkdir()
    check_shell = scripts / "check-shell.sh"
    source = REPOSITORY_ROOT / "scripts" / check_shell.name
    check_shell.write_text(source.read_text(), newline="\n")
    (scripts / "check-docker-templates.mjs").touch()

    for relative in ("tests/e2e/lib/lib.sh", "tests/e2e/resource-types/common.sh"):
        script = tmp_path / relative
        script.parent.mkdir(parents=True)
        script.write_text("#!/usr/bin/env bash\n:\n", newline="\n")

    for parent in ("cli", "runtime"):
        templates = tmp_path / parent / "shared-platform-engineering" / "docker-templates"
        templates.mkdir(parents=True)
        (templates / "fixture.sh").write_text("#!/bin/sh\n:\n", newline="\n")

    verification_scripts = [scripts / f"verify-{index}.sh" for index in range(script_count)]
    for script in verification_scripts:
        script.write_text("#!/usr/bin/env bash\n:\n", newline="\n")

    bash = shutil.which("bash")
    assert bash is not None, "Bash must be available to run check-shell.sh"
    command = [bash, "scripts/check-shell.sh"]
    result = subprocess.run(command, cwd=tmp_path, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr

    for script in verification_scripts:
        script.write_text("if then\n", newline="\n")
        result = subprocess.run(command, cwd=tmp_path, capture_output=True, text=True)
        assert result.returncode == 1, result.stderr
        assert f"check-shell: syntax error in scripts/{script.name}" in result.stderr
        script.write_text("#!/usr/bin/env bash\n:\n", newline="\n")

"""Teste le lanceur en ligne de commande avec des projets et des outils temporaires."""

import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


LAUNCHER = Path(__file__).resolve().parents[2] / "scripts" / "tests" / "run-tests.py"
GREEN = '<testsuites><testsuite><testcase name="example"/></testsuite></testsuites>'
RED = '<testsuite><testcase name="failed"><failure/></testcase></testsuite>'

# Les deux doubles écrivent là où leur outil produirait le rapport JUnit.
FAKE_TEST = r"""
set -eu
printf '%s\n' "$*" >> "$TOOL_CALLS"
if [ "$1" = ci ]; then exit "$INSTALL_EXIT"; fi
test -f source.txt
printf 'modifié' > source.txt
if [ "${REPORT_XML+x}" = x ]; then
    mkdir -p "$report_dir/nested"
    printf '%s' "$REPORT_XML" > "$report_dir/nested/TEST-example.xml"
fi
if [ "${SECOND_XML+x}" = x ]; then
    printf '%s' "$SECOND_XML" > "$report_dir/nested/TEST-second.xml"
fi
exit "$TOOL_EXIT"
"""


class RunTestsCLI(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        root = Path(temporary.name).resolve()
        self.repo = root / "repo"
        self.launcher = self.repo / ".github/scripts/tests/run-tests.py"
        self.launcher.parent.mkdir(parents=True)
        shutil.copyfile(LAUNCHER, self.launcher)
        self.results = self.repo / ".artifacts/test-results"
        self.work = root / "travail temporaire"
        self.work.mkdir()
        self.bin = root / "bin"
        self.bin.mkdir()
        self.calls = root / "calls"
        for tool in ("bash", "mkdir"):
            (self.bin / tool).symlink_to(shutil.which(tool, path=os.defpath))
        for tool in ("node", "java", "javac", "chromium", "npm"):
            executable = self.bin / tool
            body = "report_dir=reports\n" + FAKE_TEST if tool == "npm" else "exit 0\n"
            executable.write_text("#!/bin/sh\n" + body)
            executable.chmod(0o755)

    def project(self, name, files):
        project = self.repo / name
        for filename, text in {"source.txt": "original", **files}.items():
            path = project / filename
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
        return project

    def angular(self):
        return self.project("angular", {"angular.json": "{}", "package.json": "{}", "package-lock.json": "{}"})

    def spring(self, build_file="build.gradle"):
        return self.project(build_file + "-project", {
            build_file: 'plugins { id("org.springframework.boot") }',
            "gradlew": "report_dir=build/test-results/test\n" + FAKE_TEST,
            "gradle/wrapper/gradle-wrapper.jar": "",
            "gradle/wrapper/gradle-wrapper.properties": "",
        })

    def launch(self, project, *, xml=GREEN, second_xml=None, tool_exit=0, install_exit=0, from_project=False):
        self.calls.write_text("")
        env = {
            "PATH": str(self.bin),
            "TMPDIR": str(self.work),
            "TOOL_CALLS": str(self.calls),
            "TOOL_EXIT": str(tool_exit),
            "INSTALL_EXIT": str(install_exit),
        }
        if xml is not None:
            env["REPORT_XML"] = xml
        if second_xml is not None:
            env["SECOND_XML"] = second_xml
        command = [sys.executable, str(self.launcher)]
        if not from_project:
            command.append(str(project))
        return subprocess.run(command, cwd=project if from_project else self.repo, env=env,
                              capture_output=True, text=True, timeout=15)

    def test_angular_from_current_directory(self):
        project = self.angular()
        result = self.launch(project, from_project=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.calls.read_text().splitlines(), ["ci --include=dev --no-audit --no-fund", "test"])
        self.assertEqual((self.results / "angular/suite-1.xml").read_text(), GREEN)
        self.assertEqual((project / "source.txt").read_text(), "original")

    def test_spring_groovy_and_kotlin(self):
        for build_file in ("build.gradle", "build.gradle.kts"):
            with self.subTest(build_file=build_file):
                project = self.spring(build_file)
                result = self.launch(project)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(self.calls.read_text().splitlines(), ["--no-daemon --no-build-cache test"])
                self.assertEqual((self.results / "spring-boot/suite-1.xml").read_text(), GREEN)
                self.assertEqual((project / "source.txt").read_text(), "original")

    def test_command_exit_code_and_report_survive_failure(self):
        project = self.spring()
        for xml in (GREEN, RED):
            with self.subTest(xml=xml):
                result = self.launch(project, xml=xml, tool_exit=23)
                self.assertEqual(result.returncode, 23, result.stderr)
                self.assertEqual((self.results / "spring-boot/suite-1.xml").read_text(), xml)

    def test_failed_installation_stops_before_npm_test(self):
        result = self.launch(self.angular(), install_exit=37)
        self.assertEqual(result.returncode, 37, result.stderr)
        self.assertEqual(self.calls.read_text().splitlines(), ["ci --include=dev --no-audit --no-fund"])
        self.assertEqual(list(self.results.rglob("*.xml")), [])

    def test_gradle_retains_both_reports_when_second_fails(self):
        result = self.launch(self.spring(), xml=GREEN, second_xml=RED)
        self.assertEqual(result.returncode, 1, result.stderr)
        output = self.results / "spring-boot"
        self.assertEqual((output / "suite-1.xml").read_text(), GREEN)
        self.assertEqual((output / "suite-2.xml").read_text(), RED)

    def test_junit_failure_overrides_successful_command(self):
        project = self.angular()
        for xml in ('<testsuite><testcase><error/></testcase></testsuite>',
                    '<testsuite failures="1"><testcase/></testsuite>'):
            with self.subTest(xml=xml):
                result = self.launch(project, xml=xml)
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertEqual((self.results / "angular/suite-1.xml").read_text(), xml)

    def test_invalid_or_empty_junit_fails(self):
        project = self.angular()
        for xml in (None, "", "<testsuite/>", "<testsuite><testcase></testsuite>", "<other><testcase/></other>"):
            with self.subTest(xml=xml):
                result = self.launch(project, xml=xml)
                self.assertEqual(result.returncode, 1, result.stderr)

    def test_stale_reports_cannot_pass_or_remove_other_project_results(self):
        project = self.angular()
        source = project / "reports/old.xml"
        selected = self.results / "angular/nested/old.xml"
        other = self.results / "spring-boot/nested/keep.xml"
        for path in (source, selected, other):
            path.parent.mkdir(parents=True)
            path.write_text(GREEN)
        result = self.launch(project, xml=None)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(list((self.results / "angular").rglob("*.xml")), [])
        self.assertEqual(source.read_text(), GREEN)
        self.assertEqual(other.read_text(), GREEN)

    def test_ambiguous_and_unknown_projects_skip_tools(self):
        layouts = {"ambiguous": {"angular.json": "{}", "build.gradle": "id 'org.springframework.boot'"},
                   "unknown": {"build.gradle": "plugins { id 'java' }"}}
        for name, files in layouts.items():
            with self.subTest(project=name):
                result = self.launch(self.project(name, files))
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("un seul projet", result.stderr)
                self.assertEqual(self.calls.read_text(), "")

    def test_missing_node_fails_before_npm(self):
        (self.bin / "node").unlink()
        result = self.launch(self.angular())
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("node", result.stderr)
        self.assertEqual(self.calls.read_text(), "")


if __name__ == "__main__":
    unittest.main()

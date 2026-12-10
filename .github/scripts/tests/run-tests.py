#!/usr/bin/env python3
"""Exécute les tests d'un starter P6 sur une copie temporaire."""

import argparse
import fcntl
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET


REPO_ROOT = Path(__file__).resolve().parents[3]


def detect_project(project):
    angular = (project / "angular.json").is_file()
    spring = any(
        "org.springframework.boot" in build.read_text()
        for build in (project / "build.gradle", project / "build.gradle.kts")
        if build.is_file()
    )
    if angular == spring:
        raise ValueError(f"{project} doit contenir un seul projet Angular ou Spring Boot.")
    return "angular" if angular else "spring-boot"


def collect_reports(directory, output):
    reports = sorted(directory.rglob("*.xml"))
    cases = 0
    failed = False
    for report in reports:
        xml = ET.parse(report).getroot()
        if xml.tag not in ("testsuite", "testsuites"):
            raise ValueError(f"Rapport JUnit inattendu : {report.name}")
        for node in xml.iter():
            if node.tag == "testcase":
                cases += 1
            elif node.tag in ("error", "failure"):
                failed = True
            elif node.tag in ("testsuite", "testsuites"):
                if int(node.get("failures", 0)) or int(node.get("errors", 0)):
                    failed = True
    for number, report in enumerate(reports, start=1):
        shutil.copyfile(report, output / f"suite-{number}.xml")
    print(f"{cases} cas de test. Rapports JUnit : {output}")
    if not cases:
        print("Aucun cas de test trouvé dans les rapports JUnit.", file=sys.stderr)
    return bool(cases) and not failed


def run_suite(project, kind, output):
    env = os.environ.copy()
    if kind == "angular":
        tools = ("node", "npm")
        files = ("package.json", "package-lock.json")
        commands = [["npm", "ci", "--include=dev", "--no-audit", "--no-fund"], ["npm", "test"]]
        reports = "reports"
        browsers = [env["CHROME_BIN"]] if env.get("CHROME_BIN") else [
            "google-chrome", "google-chrome-stable", "chromium", "chromium-browser"
        ]
        for browser in browsers:
            chrome = shutil.which(browser)
            if chrome:
                env["CHROME_BIN"] = str(Path(chrome).absolute())
                break
        else:
            raise ValueError("Chrome ou Chromium introuvable. Définir CHROME_BIN avec son exécutable.")
    else:
        tools = ("bash", "java", "javac")
        files = ("gradlew", "gradle/wrapper/gradle-wrapper.jar", "gradle/wrapper/gradle-wrapper.properties")
        commands = [["bash", "gradlew", "--no-daemon", "--no-build-cache", "test"]]
        reports = "build/test-results/test"

    for tool in tools:
        if not shutil.which(tool):
            raise ValueError(f"Exécutable requis introuvable dans PATH : {tool}")
    for name in files:
        if not (project / name).is_file():
            raise ValueError(f"Fichier requis absent : {project / name}")

    temporary_root = Path(os.environ.get("TMPDIR") or "/tmp").resolve()
    if temporary_root.is_relative_to(project) or temporary_root.is_relative_to(REPO_ROOT):
        raise ValueError("Choisir un TMPDIR en dehors du dépôt et du projet à tester.")
    with tempfile.TemporaryDirectory(prefix="p6-tests-", dir=temporary_root) as temp:
        work = Path(temp) / "project"
        generated = {".git", ".angular", ".artifacts", ".gradle", "node_modules", "dist", "build",
                     "coverage", "reports", "test-results"}
        shutil.copytree(project, work, ignore=lambda path, names: generated if Path(path) == project else ())
        for command in commands:
            print("+", *command, flush=True)
            status = subprocess.run(command, cwd=work, env=env).returncode
            if status:
                break

        # Conserver aussi le rapport que la suite produit lors d'un échec.
        passed = collect_reports(work / reports, output)
        if status:
            return status if status > 0 else 128 - status
        return 0 if passed else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", nargs="?", type=Path, default=Path.cwd(),
                        help="dossier du projet (par défaut : dossier courant)")
    project = parser.parse_args().project.resolve()
    kind = detect_project(project)
    output = REPO_ROOT / ".artifacts" / "test-results" / kind
    print(f"Projet détecté : {kind} ({project})", flush=True)
    if output.resolve() != output:
        raise ValueError(f"Le répertoire de résultats doit être un dossier local : {output}")
    output.mkdir(parents=True, exist_ok=True)
    with (output / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for old in output.rglob("*.xml"):
            old.unlink()
        return run_suite(project, kind, output)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, ET.ParseError) as error:
        sys.exit(f"Erreur : {error}")

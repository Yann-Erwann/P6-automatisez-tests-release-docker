"""Compare les CVE des rapports Trivy et OSV avec le catalogue KEV de la CISA."""

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.request import urlopen


CVE = re.compile(r"CVE-[0-9]{4}-[0-9]{4,}")
SOURCES = (
    "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
    "https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json",
)


def identifiers(path):
    report = json.loads(path.read_bytes())
    if path.suffix == ".sarif":
        for run in report["runs"]:
            aliases = {rule["id"]: rule.get("deprecatedIds", [])
                       for rule in run["tool"]["driver"].get("rules", [])}
            for result in run["results"]:
                rule = result["ruleId"]
                yield [rule, *aliases.get(rule, [])]
    else:
        for target in report["Results"]:
            for finding in target.get("Vulnerabilities", []):
                yield [finding["VulnerabilityID"], *finding.get("VendorIDs", [])]


def catalog(local):
    for source in [local] if local else SOURCES:
        try:
            if local:
                raw = local.read_bytes()
            else:
                with urlopen(source, timeout=20) as response:
                    raw = response.read()
            data = json.loads(raw)
            entries = data["vulnerabilities"]
            known = {entry["cveID"] for entry in entries}
            if (not known or len(known) != len(entries) or len(known) != data["count"]
                    or not all(CVE.fullmatch(item) for item in known)):
                raise ValueError("Inventaire KEV incohérent")
            return known, {"source": str(source), "dateReleased": data["dateReleased"],
                           "count": len(known), "sha256": hashlib.sha256(raw).hexdigest()}
        except (OSError, KeyError, TypeError, ValueError) as error:
            print(f"Catalogue KEV inutilisable ({source}) : {error}", file=sys.stderr)
    raise SystemExit("Vérification KEV impossible.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, help="Copie locale du catalogue JSON de la CISA")
    parser.add_argument("reports", type=Path, nargs="+")
    args = parser.parse_args()
    reports = {}
    for path in args.reports:
        cves = set()
        unmapped = 0
        for ids in identifiers(path):
            found = {value for value in ids if CVE.fullmatch(value)}
            cves.update(found)
            unmapped += not found
        reports[path.name] = {"cves": sorted(cves), "withoutCve": unmapped}

    # Aucun appel externe quand les scanners n'ont émis aucune CVE.
    known, metadata = set(), None
    if any(report["cves"] for report in reports.values()):
        known, metadata = catalog(args.catalog)
    for report in reports.values():
        report["matches"] = sorted(known.intersection(report["cves"]))
    print(json.dumps({"catalog": metadata, "reports": reports}, indent=2))


if __name__ == "__main__":
    main()

import json
import os
from datetime import datetime, timezone
from pathlib import Path

directory = Path(os.environ['RUNNER_TEMP']) / 'reports'
report = json.loads((directory / 'trivy.json').read_text())
if report['SchemaVersion'] != 2 or not isinstance(report['Results'], list):
    raise SystemExit('Rapport Trivy incomplet.')
if os.environ['CHECK'] == 'secrets':
    count = sum(len(target.get('Secrets', [])) for target in report['Results'])
    outcome = {'policy': 'secrets détectés', 'detected': count, 'excepted': 0, 'blocked': count}
elif os.environ['CHECK'] == 'infrastructure':
    detected = sum(
        finding['Status'] == 'FAIL' and finding['Severity'] in ('HIGH', 'CRITICAL')
        for target in report['Results']
        for finding in target.get('Misconfigurations', [])
    )
    outcome = {'policy': 'IaC HIGH/CRITICAL', 'evaluatedAtUTC': str(datetime.now(timezone.utc).date()),
               'detected': detected, 'excepted': 0, 'blocked': detected}
else:
    raise SystemExit('Contrôle Trivy inconnu.')
(directory / 'policy.json').write_text(json.dumps(outcome, ensure_ascii=False) + '\n')
print(json.dumps(outcome, ensure_ascii=False))
raise SystemExit(int(outcome['blocked'] > 0))

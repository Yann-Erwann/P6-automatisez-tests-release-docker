import json
import os
from datetime import date, datetime, timezone
from pathlib import Path

directory = Path(os.environ['RUNNER_TEMP']) / 'reports'
report = json.loads((directory / 'trivy.json').read_text())
if report['SchemaVersion'] != 2 or not isinstance(report['Results'], list):
    raise SystemExit('Rapport Trivy incomplet.')
if os.environ['CHECK'] == 'secrets':
    count = sum(len(target.get('Secrets', [])) for target in report['Results'])
    outcome = {'policy': 'secrets détectés', 'detected': count, 'excepted': 0, 'blocked': count}
elif os.environ['CHECK'] == 'infrastructure':
    today = datetime.now(timezone.utc).date()
    exception = json.loads(Path('.github/config/trivy/postgres-bootstrap.json').read_text())
    start = date.fromisoformat(exception['validFromUTC'])
    expiry = date.fromisoformat(exception['expiresExclusiveUTC'])
    exception['active'] = start <= today < expiry
    detected = excepted = 0
    for target in report['Results']:
        for finding in target.get('Misconfigurations', []):
            if finding['Status'] != 'FAIL' or finding['Severity'] not in ('HIGH', 'CRITICAL'):
                continue
            detected += 1
            if (exception['active'] and excepted < exception['maxOccurrences']
                    and target['Class'] == 'config' and target['Type'] == 'dockerfile'
                    and target['Target'] == exception['path'] and finding['ID'] == exception['rule']
                    and finding['Severity'] == exception['severity']):
                excepted += 1
    outcome = {'policy': 'IaC HIGH/CRITICAL', 'evaluatedAtUTC': str(today), 'exception': exception,
               'detected': detected, 'excepted': excepted, 'blocked': detected - excepted}
else:
    raise SystemExit('Contrôle Trivy inconnu.')
(directory / 'policy.json').write_text(json.dumps(outcome, ensure_ascii=False) + '\n')
print(json.dumps(outcome, ensure_ascii=False))
raise SystemExit(int(outcome['blocked'] > 0))

"""Checks the README's Python redaction example, as an adopter would copy it.

The snippet is taken from README.md and run on every example in its own folder, with the bundles beside it. A record
that passes its bundle must come out exactly as `rws-redact` prints it; a record that doesn't (the invalid examples, and
a valid one with personal data planted where the list can't name it) must be refused, with nothing printed. That second
half is the point: redacting an invalid record could let data through.

Run from the repository root after `npm run build`, with jsonschema[format-nongpl] installed:
python test/python/check_redaction.py
"""
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
readme = (root / "README.md").read_text()
blocks = re.findall(r"```python\n(.*?)```", readme, re.S)
snippet = next(b for b in blocks if "sensitive-fields.json" in b)
script = snippet + "\nprint(json.dumps(record))\n"

fall = json.loads((root / "examples/patient-safety-incident/valid-inpatient-fall.json").read_text())
planted = [
    ("unknown field", {**fall, "patientName": "Jane Q. Planted"}),
    ("text where a person belongs", {**fall, "reporter": "Nurse Ann Planted, ext 4411"}),
]
cases = [(p.relative_to(root), json.loads(p.read_text())) for p in sorted(root.glob("examples/*/*.json"))
         if not p.name.endswith(".expect.json")]
cases += [(f"planted: {name}", record) for name, record in planted]

checked = wrong = 0
with tempfile.TemporaryDirectory() as tmp:
    work = Path(tmp)
    shutil.copytree(root / "bundles", work / "bundles")
    (work / "redact.py").write_text(script)
    for name, record in cases:
        (work / "my-record.json").write_text(json.dumps(record))
        py = subprocess.run([sys.executable, "-I", "redact.py"], cwd=work, capture_output=True, text=True)
        node = subprocess.run(["node", str(root / "dist/cli.js"), str(work / "my-record.json"), "--schema-only"],
                              capture_output=True, text=True)
        valid = node.returncode == 0
        checked += 1
        if valid:
            js = subprocess.run(["node", str(root / "dist/redact-cli.js"), str(work / "my-record.json")],
                                capture_output=True, text=True)
            ok = py.returncode == 0 and json.loads(py.stdout) == json.loads(js.stdout)
        else:
            ok = py.returncode != 0 and py.stdout == ""
        if not ok:
            wrong += 1
            print(f"MISMATCH {name}: schema-valid={valid}, python exit {py.returncode}, output {py.stdout[:200]!r}")

print(f"{checked} records redacted in Python and compared with rws-redact, {wrong} mismatches")
sys.exit(1 if wrong else 0)

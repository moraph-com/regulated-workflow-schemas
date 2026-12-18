"""Checks the bundles in Python, as the README's Python example uses them.

Every example in examples/ is validated against its bundle alone with jsonschema (format checks on), and the result
must match what the example expects of the JSON Schema: valid examples pass, and an invalid one fails exactly when its
.expect.json lists an error from the schema (examples that only break a cross-field rule pass the schema). Fetching
anything over the network is refused, so an unresolved reference fails instead of being downloaded.

Run from the repository root with jsonschema[format-nongpl] installed: python test/python/check_bundles.py
"""
import json
import sys
import urllib.request
from pathlib import Path

from jsonschema import Draft202012Validator


def refuse(*args, **kwargs):
    raise RuntimeError("a network fetch was attempted: a reference did not resolve inside the bundle")


urllib.request.urlopen = refuse

root = Path(__file__).resolve().parents[2]
checked = wrong = 0
for example in sorted(root.glob("examples/*/*.json")):
    if example.name.endswith(".expect.json"):
        continue
    bundle = json.loads((root / "bundles" / f"{example.parent.name}.schema.json").read_text())
    validator = Draft202012Validator(bundle, format_checker=Draft202012Validator.FORMAT_CHECKER)
    ok = not any(validator.iter_errors(json.loads(example.read_text())))
    if example.name.startswith("valid-"):
        want = True
    else:
        expected = json.loads(example.with_name(example.name.replace(".json", ".expect.json")).read_text())
        want = not any(e["source"] == "schema" for e in expected["errors"])
    checked += 1
    if ok != want:
        wrong += 1
        print(f"MISMATCH {example.relative_to(root)}: jsonschema says {ok}, expected {want}")

print(f"{checked} examples checked against their bundles in Python, {wrong} mismatches")
sys.exit(1 if wrong or not checked else 0)

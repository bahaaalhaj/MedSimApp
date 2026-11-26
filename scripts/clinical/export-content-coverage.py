import collections
import csv
import json
import io
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "docs/development/content-completion"
OUT.mkdir(parents=True, exist_ok=True)
CHECK = "--check" in sys.argv
before = list(
    csv.DictReader((OUT / "history-coverage.before-30633d5.csv").open(encoding="utf8"))
)
after = list(
    csv.DictReader(
        (ROOT / "docs/development/student-feedback/history-coverage.csv").open(
            encoding="utf8"
        )
    )
)
content = json.loads(
    (ROOT / "src/clinical/content-revisions.json").read_text(encoding="utf8")
)
sources = json.loads(
    (ROOT / "src/clinical/content-sources.json").read_text(encoding="utf8")
)


def key(row):
    return row["caseId"], row["domain"], row["question"]


updated = {key(r): r for r in after}
assert len(before) == len(after) == len(updated) == 2016
assert {key(row) for row in before} == set(updated), "Fixed probes must not be removed or substituted"
assert collections.Counter(row["status"] for row in before) == {
    "missing": 1235, "exists-understood": 762, "exists-matching-fails": 18,
    "clarification-or-not-applicable": 1,
}, "The reproduced baseline must remain frozen"
repairs = []
for row in before:
    if row["status"] != "exists-matching-fails":
        continue
    current = updated[key(row)]
    fact = next(
        r
        for r in content["history"]
        if r["caseId"] == row["caseId"] and r["domain"] == row["domain"]
    )
    repairs.append(
        {
            "caseId": row["caseId"],
            "question": row["question"],
            "before": row["status"],
            "after": current["status"],
            "sourceField": fact["sourceField"],
            "sourceExcerpt": fact["sourceExcerpt"],
            "focusedFactId": fact["id"],
            "answer": fact["answer"],
            "reason": "Separate event timeline; generic question requires a referent"
            if fact.get("requiresSubject")
            else "Opening/profile chronology lacked a focused history representation",
            "caseVersion": "1.1.0 -> 1.2.0",
            "scoreable": False,
        }
    )


def write(name, rows):
    stream = io.StringIO(newline="")
    writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
    save(name, stream.getvalue())


def save(name, text):
    if CHECK:
        assert (OUT / name).read_text(encoding="utf8").replace(
            "\r\n", "\n"
        ) == text.replace("\r\n", "\n"), f"Stale {name}"
    else:
        (OUT / name).write_text(text, encoding="utf8", newline="")


write("matching-gap-repairs.csv", repairs)
scopes = {r["caseId"]: r for r in content["draftCases"]}
applicability = []
for row in after:
    if row["status"] != "missing":
        continue
    domain = row["domain"]
    case = scopes[row["caseId"]]
    if domain in {
        "onset",
        "duration",
        "progression",
        "associated",
        "concerns",
        "family",
    }:
        classification = "targeted-clinical-context"
        action = "Review the presenting concern and existing focused sources; author only a supported missing clinical detail, not a blanket denial."
    elif domain in {
        "occupation",
        "living-circumstances",
        "social-support",
        "marital-status",
        "partnership-status",
    }:
        classification = "context-draft-awaiting-review"
        action = "Review the explicit independent fictional context facts, including private/caregiver responses where authored."
    elif domain in {
        "sexual",
        "menstrual",
        "obstetric",
        "pediatric",
        "exposure",
        "surgery",
    }:
        priority = (
            case["caseId"] in {"endo-004", "obgyn-002", "obgyn-003", "obgyn-006"}
            and domain in {"sexual", "menstrual", "obstetric"}
        ) or (case["caseId"].startswith("peds-") and domain == "pediatric")
        classification = (
            "specialty-priority-review"
            if priority
            else "conditional-or-outside-modeled-scope"
        )
        action = "Use the case-specific pathway and interview context to decide applicability. Missing is not a negative or automatic not-applicable finding."
    else:
        classification = "core-history-review"
        action = "Reconcile with original and previously approved core-history facts; do not infer health or absence."
    applicability.append(
        {
            **{k: row[k] for k in ["caseId", "domain", "question"]},
            "classification": classification,
            "action": action,
            "caseSpecificPathwayAction": case["pathwayReview"]["qualifiedReviewAction"],
        }
    )
write("remaining-probe-applicability.csv", applicability)
stats = {
    "baselineCommit": "30633d5",
    "assignableCases": 72,
    "specialties": 24,
    "archivedUntouched": 168,
    "before": dict(collections.Counter(r["status"] for r in before)),
    "after": dict(collections.Counter(r["status"] for r in after)),
    "remainingProbeClassification": dict(
        collections.Counter(r["classification"] for r in applicability)
    ),
    "activeFocusedFacts": len(content["history"]),
    "scopedExistingFacts": len(content["historyScopes"]),
    "activeSelectionCorrections": len(content["investigationSelectionOverrides"]),
    "revisedRuntimeCases": len(
        {
            r["caseId"]
            for k in ["history", "historyScopes", "investigationSelectionOverrides"]
            for r in content[k]
        }
    ),
    "historyDrafts": sum(len(c["history"]) for c in content["draftCases"]),
    "investigationDrafts": sum(
        len(c["investigationDrafts"]) for c in content["draftCases"]
    ),
    "casesWithInvestigationDrafts": sum(
        bool(c["investigationDrafts"]) for c in content["draftCases"]
    ),
    "sources": len(sources),
    "sourceStatus": dict(collections.Counter(r["verificationStatus"] for r in sources)),
}
save("coverage-summary.json", json.dumps(stats, indent=2) + "\n")
print(json.dumps(stats))

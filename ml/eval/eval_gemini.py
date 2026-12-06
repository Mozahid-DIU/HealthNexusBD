"""Score Google Gemini on the test set, as the large-model comparison.

Gemini gets the same candidates and the full instructions (SYSTEM_FULL) that the zero-shot
base models get, with JSON output mode and temperature 0. The test lines hold no patient data.

The key is read from backend/.env (GEMINI_API_KEY) and never printed.

Usage:  python ml/eval/eval_gemini.py [--model gemini-3.1-flash-lite]
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path

ML = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ML))

from rx.schema import SYSTEM_FULL, user_message  # noqa: E402
from rx.scoring import Score  # noqa: E402

ENV = ML.parent / "backend" / ".env"
RESULTS = ML / "results"


def api_key() -> str:
    for line in ENV.read_text(encoding="utf-8").splitlines():
        if line.startswith("GEMINI_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise SystemExit("GEMINI_API_KEY is not set in backend/.env")


def ask(model: str, key: str, user: str) -> tuple[str, float]:
    body = json.dumps({
        "systemInstruction": {"parts": [{"text": SYSTEM_FULL}]},
        "contents": [{"role": "user", "parts": [{"text": user}]}],
        "generationConfig": {"temperature": 0, "responseMimeType": "application/json", "maxOutputTokens": 800},
    }).encode()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    for attempt in range(6):
        req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json", "x-goog-api-key": key})
        start = time.time()
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = json.load(resp)
            parts = data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
            return "".join(p.get("text", "") for p in parts), time.time() - start
        except urllib.error.HTTPError as err:
            if err.code in (429, 500, 503) and attempt < 5:
                time.sleep(10 * (attempt + 1))
                continue
            raise SystemExit(f"Gemini error {err.code}") from None
        except (urllib.error.URLError, TimeoutError):
            time.sleep(5 * (attempt + 1))
    return "", 0.0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="gemini-3.1-flash-lite")
    parser.add_argument("--pause", type=float, default=4.5, help="seconds between calls (free-tier rate limit)")
    args = parser.parse_args()

    key = api_key()
    cases = [json.loads(line) for line in (ML / "data" / "test_prompts.jsonl").open(encoding="utf-8")]
    RESULTS.mkdir(exist_ok=True)
    score, by_tag, preds, latencies = Score(), defaultdict(Score), [], []
    for n, case in enumerate(cases, 1):
        answer, seconds = ask(args.model, key, user_message(case["line"], case["candidates"]))
        latencies.append(seconds)
        detail = score.add(case["meds"], answer)
        by_tag[case["tag"]].add(case["meds"], answer)
        preds.append({"id": case["id"], "tag": case["tag"], "line": case["line"], "answer": answer, "detail": detail})
        if n % 20 == 0:
            print(f"{n}/{len(cases)}", flush=True)
        time.sleep(args.pause)

    tag = f"gemini-{args.model}"
    latencies.sort()
    result = {"system": tag, **score.summary(),
              "median_seconds_per_line": round(latencies[len(latencies) // 2], 2),
              "by_tag": {t: s.summary()["field_avg_%"] for t, s in sorted(by_tag.items())}}
    (RESULTS / f"preds_{tag}.jsonl").write_text("\n".join(json.dumps(p, ensure_ascii=False) for p in preds), encoding="utf-8")
    (RESULTS / f"score_{tag}.json").write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())

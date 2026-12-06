"""HealthNexus-Med inference server (Hugging Face Space, CPU).

POST /parse  {"line": str, "candidates": [str]}  ->  {"text": str, "ms": int, "model": str}
GET  /health                                       ->  {"ok": true, "model": str}

The prompt is built exactly as in training (rx_schema.SYSTEM_SHORT + user_message, Qwen3
chat format with thinking off), and decoding is constrained by a JSON grammar, so the answer
is always valid JSON of the agreed shape. The backend still validates it.

Every /parse call needs the shared secret in the x-api-key header (RX_MODEL_API_KEY).
Nothing is logged except timings.
"""

from __future__ import annotations

import hmac
import json
import os
import threading
import time
from pathlib import Path

from fastapi import FastAPI, Header, HTTPException
from huggingface_hub import hf_hub_download
from llama_cpp import Llama, LlamaGrammar
from pydantic import BaseModel, Field

from rx_schema import FORMS, SYSTEM_SHORT, TIMINGS, user_message

MODEL_REPO = os.environ.get("RX_MODEL_REPO", "Mozahid501/healthnexus-med")
MODEL_FILE = os.environ.get("RX_MODEL_FILE", "healthnexus-med-qwen3-1.7b-q4_k_m.gguf")
API_KEY = os.environ.get("RX_MODEL_API_KEY", "")
MAX_NEW_TOKENS = 400

ANSWER_SCHEMA = {
    "type": "object",
    "properties": {
        "meds": {
            "type": "array",
            "minItems": 1,
            "maxItems": 8,
            "items": {
                "type": "object",
                "properties": {
                    "brand": {"type": "string"},
                    "generic": {"type": ["string", "null"]},
                    "strength": {"type": ["string", "null"]},
                    "form": {"enum": [*FORMS, None]},
                    "schedule": {"anyOf": [{"type": "array", "items": {"type": "number"}, "minItems": 1, "maxItems": 6}, {"type": "null"}]},
                    "timing": {"enum": [*TIMINGS, None]},
                    "days": {"type": ["integer", "null"]},
                    "ongoing": {"type": "boolean"},
                    "prn": {"type": "boolean"},
                    "note": {"type": ["string", "null"]},
                },
                "required": ["brand", "generic", "strength", "form", "schedule", "timing", "days", "ongoing", "prn", "note"],
            },
        }
    },
    "required": ["meds"],
}


def prompt(system: str, user: str) -> str:
    """Identical to ml/train/train_eval.py prompt()."""
    return (
        f"<|im_start|>system\n{system}<|im_end|>\n<|im_start|>user\n{user}<|im_end|>\n"
        "<|im_start|>assistant\n<think>\n\n</think>\n\n"
    )


model_path = Path(hf_hub_download(MODEL_REPO, MODEL_FILE))
# Containers often report the host's core count, not their own share: set RX_THREADS there.
THREADS = int(os.environ.get("RX_THREADS") or os.cpu_count() or 2)
llm = Llama(model_path=str(model_path), n_ctx=2048, n_threads=THREADS, verbose=False)
# RX_GRAMMAR=0 turns the JSON grammar off (faster; the backend still validates every answer).
USE_GRAMMAR = os.environ.get("RX_GRAMMAR", "1") != "0"
grammar = LlamaGrammar.from_json_schema(json.dumps(ANSWER_SCHEMA), verbose=False) if USE_GRAMMAR else None
lock = threading.Lock()  # one generation at a time on a 2-vCPU box

app = FastAPI(title="HealthNexus-Med", docs_url=None, redoc_url=None)


class ParseRequest(BaseModel):
    line: str = Field(min_length=1, max_length=300)
    candidates: list[str] = Field(default_factory=list, max_length=12)


@app.get("/health")
def health() -> dict:
    return {"ok": True, "model": MODEL_FILE}


@app.post("/parse")
def parse(req: ParseRequest, x_api_key: str = Header(default="")) -> dict:
    if not API_KEY or not hmac.compare_digest(x_api_key.encode(), API_KEY.encode()):
        raise HTTPException(status_code=401, detail="unauthorized")
    text = prompt(SYSTEM_SHORT, user_message(req.line, [c[:300] for c in req.candidates]))
    start = time.time()
    with lock:
        out = llm.create_completion(text, max_tokens=MAX_NEW_TOKENS, temperature=0.0, grammar=grammar, stop=["<|im_end|>"])
    ms = int((time.time() - start) * 1000)
    print(f"parse {ms} ms", flush=True)
    return {"text": out["choices"][0]["text"].strip(), "ms": ms, "model": MODEL_FILE}

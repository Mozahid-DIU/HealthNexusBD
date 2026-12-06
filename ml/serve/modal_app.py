"""HealthNexus-Med on Modal (CPU, scales to zero when idle).

Serves the same FastAPI app as the Docker Space (app.py): POST /parse, GET /health.
Both GGUF files are baked into the image, so a cold start only loads the model from disk.

Deploy (from the repo root, after `python -m modal setup`):
    python -m modal deploy ml/serve/modal_app.py
Options (environment variables at deploy time): RX_SIZE=1.7b|0.6b, RX_CORES (physical cores),
RX_GRAMMAR=1 to constrain decoding with the JSON grammar, RX_LABEL for a separate test app.

Defaults are the fastest accurate setup measured on 2026-12-06 (10 test lines each, median
time per line from Bangladesh, network included): 1.7B, 4 cores, no grammar 4.3 s;
with grammar 5.3 s; 0.6B on 2 cores 3.6 s without grammar, 5.7 s with it. The grammar is off
because the fine-tuned model gave valid JSON on every test line without it, and the backend
validates each answer and falls back to Gemini if one is not.

The shared key RX_MODEL_API_KEY is read from backend/.env at deploy time and stored as a
Modal secret; it is never printed. The endpoint URL is printed by `modal deploy`.
"""

from __future__ import annotations

import os
from pathlib import Path

import modal

REPO = "Mozahid501/healthnexus-med"
FILES = {
    "1.7b": "healthnexus-med-qwen3-1.7b-q4_k_m.gguf",
    "0.6b": "healthnexus-med-qwen3-0.6b-q4_k_m.gguf",
}
SIZE = os.environ.get("RX_SIZE", "1.7b")
CORES = int(os.environ.get("RX_CORES", "4"))  # Modal counts physical cores (1 core = 2 vCPU)
SERVE = Path(__file__).resolve().parent
LABEL = os.environ.get("RX_LABEL", "healthnexus-med")  # app name and URL label


def read_key() -> dict[str, str]:
    """The shared key from backend/.env (deploy machine only)."""
    for line in (SERVE.parents[1] / "backend" / ".env").read_text(encoding="utf-8").splitlines():
        if line.startswith("RX_MODEL_API_KEY="):
            return {"RX_MODEL_API_KEY": line.split("=", 1)[1].strip()}
    raise SystemExit("RX_MODEL_API_KEY is missing from backend/.env")


download = "; ".join(f"hf_hub_download('{REPO}', '{f}')" for f in FILES.values())
image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("build-essential", "cmake")
    # Build for plain AVX2, not the build machine's own CPU, so it runs on any worker.
    .env({"CMAKE_ARGS": "-DGGML_NATIVE=OFF -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON", "HF_HOME": "/models"})
    .pip_install("fastapi==0.115.6", "pydantic==2.10.4", "huggingface_hub>=0.27", "llama-cpp-python==0.3.38")
    .run_commands(f'python -c "from huggingface_hub import hf_hub_download; {download}"')
    .env({"HF_HUB_OFFLINE": "1", "RX_MODEL_REPO": REPO, "RX_MODEL_FILE": FILES[SIZE], "RX_THREADS": str(CORES), "RX_GRAMMAR": os.environ.get("RX_GRAMMAR", "0")})
    .add_local_file(SERVE / "app.py", "/root/app.py")
    # The prompt contract is the training one, ml/rx/schema.py, never a stale copy.
    .add_local_file(SERVE.parent / "rx" / "schema.py", "/root/rx_schema.py")
)

app = modal.App(LABEL)
secret = modal.Secret.from_dict(read_key() if modal.is_local() else {})


@app.function(image=image, secrets=[secret], cpu=CORES, memory=3072, scaledown_window=120, timeout=120)
@modal.concurrent(max_inputs=4)
@modal.asgi_app(label=LABEL)
def web():
    import app as server  # loads the model once per container

    return server.app

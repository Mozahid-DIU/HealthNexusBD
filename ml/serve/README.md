---
title: HealthNexus-Med
emoji: 💊
colorFrom: teal
colorTo: blue
sdk: docker
app_port: 7860
pinned: false
license: apache-2.0
---

# HealthNexus-Med inference server

Reads one line of a Bangladeshi prescription ("Tab. Napa 500 1+1+1 খাবার পরে ৫ দিন") into
structured fields, for the HealthNexus BD backend. The model is a LoRA fine-tune of Qwen3
(Apache-2.0), quantised to 4-bit GGUF and run with llama.cpp on CPU. Output is constrained
by a JSON grammar.

- `POST /parse` `{"line": "...", "candidates": ["Napa | Paracetamol | 500 mg | Tablet", ...]}`
  with header `x-api-key`. Returns `{"text": "<json>", "ms": 1234, "model": "..."}`.
- `GET /health`

Secrets (Space settings): `RX_MODEL_API_KEY`, the shared key the backend sends.
Optional variables: `RX_MODEL_REPO`, `RX_MODEL_FILE`.

**Where it runs now:** Modal (`modal_app.py`), because Hugging Face Docker Spaces on free CPU
need a PRO plan since 2026. This README and the Dockerfile still work for a Space on a PRO account.

Not a medical device: the doctor reviews every field before a prescription is saved.
Training data, method and evaluation: the `ml/` folder of the HealthNexus BD repository.

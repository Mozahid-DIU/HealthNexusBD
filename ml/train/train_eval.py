"""HealthNexus-Med: fine-tune and evaluate on Kaggle (one T4 GPU).

For each base model:
  1. score the base model zero-shot on the test set (full instructions + one example);
  2. LoRA fine-tune on the synthetic training set (loss on the answer only);
  3. score the fine-tuned model on the test set (short instructions, as trained);
  4. merge the adapter and save the model for GGUF conversion.

Inputs come from the Kaggle dataset `healthnexus-rx-data` (train/val/test_prompts + rx/).
Everything is written to /kaggle/working/<model>/ as soon as it exists, so a crash keeps
what finished. Greedy decoding throughout, so the scores are reproducible.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
import traceback
from pathlib import Path

if not os.environ.get("HNX_SKIP_INSTALL"):
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "transformers>=4.51,<5", "peft>=0.13", "accelerate"], check=True)
    # Kaggle preinstalls torchao 0.10; recent peft refuses to build LoRA layers while an old
    # torchao is importable. This script does not use torchao, so remove it.
    subprocess.run([sys.executable, "-m", "pip", "uninstall", "-y", "-q", "torchao"], check=False)

# Less fragmentation on a 15 GB T4 (set before torch starts using the GPU).
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")

import torch  # noqa: E402
from peft import LoraConfig, get_peft_model  # noqa: E402
from transformers import AutoModelForCausalLM, AutoTokenizer, Trainer, TrainingArguments  # noqa: E402

# HNX_DATA / HNX_OUT override the Kaggle paths; HNX_SMOKE=1 runs a tiny end-to-end check.
SMOKE = os.environ.get("HNX_SMOKE") == "1"
DATA = Path(os.environ["HNX_DATA"]) if os.environ.get("HNX_DATA") else next(p for p in Path("/kaggle/input").rglob("train.jsonl")).parent
# The dataset ships rx/ flat (rx_schema.py ...); rebuild the package next to the script.
PKG = Path(os.environ.get("HNX_OUT", "/kaggle/working")) / "_pkg" / "rx"
PKG.mkdir(parents=True, exist_ok=True)
(PKG / "__init__.py").write_text("")
for part in ("schema", "retrieval", "scoring"):
    shutil.copy(DATA / f"rx_{part}.py", PKG / f"{part}.py")
sys.path.insert(0, str(PKG.parent))
from rx.schema import SYSTEM_FULL, SYSTEM_SHORT, user_message  # noqa: E402
from rx.scoring import Score  # noqa: E402

OUT = Path(os.environ.get("HNX_OUT", "/kaggle/working"))
MODELS = os.environ.get("HNX_MODELS", "Qwen/Qwen3-1.7B,Qwen/Qwen3-0.6B").split(",")
MAX_LEN = 1024
MAX_NEW = 24 if SMOKE else 400
SEED = 7


def prompt(system: str, user: str) -> str:
    """Qwen3 chat format with thinking switched off. The server builds exactly this string."""
    return (
        f"<|im_start|>system\n{system}<|im_end|>\n<|im_start|>user\n{user}<|im_end|>\n"
        "<|im_start|>assistant\n<think>\n\n</think>\n\n"
    )


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.open(encoding="utf-8")]


def check_template(tok) -> None:
    msgs = [{"role": "system", "content": "S"}, {"role": "user", "content": "U"}]
    rendered = tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True, enable_thinking=False)
    # Training and serving both use prompt(), so they always agree; this only reports
    # whether prompt() also matches the model's own chat template.
    print("chat template matches prompt():", rendered == prompt("S", "U"), flush=True)


@torch.no_grad()
def evaluate(model, tok, cases: list[dict], system: str, tag: str, out_dir: Path, batch: int = 16) -> dict:
    model.eval()
    tok.padding_side = "left"
    stop = [tok.convert_tokens_to_ids("<|im_end|>"), tok.eos_token_id]
    score, preds = Score(), []
    by_tag: dict[str, Score] = {}
    start = time.time()
    for i in range(0, len(cases), batch):
        chunk = cases[i : i + batch]
        texts = [prompt(system, user_message(c["line"], c["candidates"])) for c in chunk]
        enc = tok(texts, return_tensors="pt", padding=True).to(model.device)
        gen = model.generate(**enc, max_new_tokens=MAX_NEW, do_sample=False, eos_token_id=stop, pad_token_id=tok.pad_token_id)
        for c, g in zip(chunk, gen):
            answer = tok.decode(g[enc["input_ids"].shape[1] :], skip_special_tokens=True).strip()
            detail = score.add(c["meds"], answer)
            by_tag.setdefault(c["tag"], Score()).add(c["meds"], answer)
            preds.append({"id": c["id"], "tag": c["tag"], "line": c["line"], "answer": answer, "detail": detail})
    seconds = time.time() - start
    result = {"system": tag, **score.summary(), "gpu_seconds_per_line": round(seconds / len(cases), 3),
              "by_tag": {t: s.summary()["field_avg_%"] for t, s in sorted(by_tag.items())}}
    (out_dir / f"preds_{tag}.jsonl").write_text("\n".join(json.dumps(p, ensure_ascii=False) for p in preds), encoding="utf-8")
    (out_dir / f"score_{tag}.json").write_text(json.dumps(result, indent=1, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False), flush=True)
    return result


class AnswerOnly(torch.utils.data.Dataset):
    """Tokenised examples; the loss covers only the answer and its end token."""

    def __init__(self, rows: list[dict], tok) -> None:
        self.items = []
        self.skipped = 0
        for row in rows:
            system, user, answer = (m["content"] for m in row["messages"])
            p_ids = tok(prompt(system, user), add_special_tokens=False)["input_ids"]
            a_ids = tok(answer + "<|im_end|>\n", add_special_tokens=False)["input_ids"]
            # Too long to fit: skip it. Cutting it would teach the model a broken JSON ending.
            if len(p_ids) + len(a_ids) > MAX_LEN:
                self.skipped += 1
                continue
            self.items.append((p_ids + a_ids, [-100] * len(p_ids) + a_ids))

    def __len__(self) -> int:
        return len(self.items)

    def __getitem__(self, i: int) -> dict:
        ids, labels = self.items[i]
        return {"input_ids": ids, "labels": labels}


def collate(pad_id: int):
    def fn(batch: list[dict]) -> dict:
        width = max(len(b["input_ids"]) for b in batch)
        ids = torch.full((len(batch), width), pad_id)
        labels = torch.full((len(batch), width), -100)
        mask = torch.zeros((len(batch), width), dtype=torch.long)
        for i, b in enumerate(batch):
            n = len(b["input_ids"])
            ids[i, :n] = torch.tensor(b["input_ids"])
            labels[i, :n] = torch.tensor(b["labels"])
            mask[i, :n] = 1
        return {"input_ids": ids, "labels": labels, "attention_mask": mask}

    return fn


def run(model_id: str, train: list[dict], val: list[dict], test: list[dict]) -> dict:
    name = model_id.split("/")[-1]
    out_dir = OUT / name
    out_dir.mkdir(parents=True, exist_ok=True)
    torch.manual_seed(SEED)

    tok = AutoTokenizer.from_pretrained(model_id)
    check_template(tok)
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token
    if torch.cuda.is_available():
        model = AutoModelForCausalLM.from_pretrained(model_id, torch_dtype=torch.float16, device_map={"": 0})
    else:  # smoke test on CPU
        model = AutoModelForCausalLM.from_pretrained(model_id, torch_dtype=torch.float32)

    results = {"base": evaluate(model, tok, test, SYSTEM_FULL, f"{name}-base", out_dir)}

    model.gradient_checkpointing_enable()
    model.enable_input_require_grads()
    model = get_peft_model(model, LoraConfig(
        r=16, lora_alpha=32, lora_dropout=0.05, task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    ))
    # LoRA weights train in fp32 for stability; the frozen base stays fp16.
    for p in model.parameters():
        if p.requires_grad:
            p.data = p.data.float()
    model.print_trainable_parameters()

    tok.padding_side = "right"
    args = TrainingArguments(
        # Batch 2 x 8 accumulation = 16 per step, as planned, at half the memory: the logits of
        # Qwen3's 152k-token vocabulary are the largest tensor in a step.
        output_dir=str(out_dir / "ckpt"), num_train_epochs=1 if SMOKE else 3, per_device_train_batch_size=2,
        gradient_accumulation_steps=8, learning_rate=2e-4, lr_scheduler_type="cosine", warmup_ratio=0.05,
        logging_steps=10, eval_strategy="epoch", save_strategy="no", fp16=torch.cuda.is_available(), report_to=[], seed=SEED,
        per_device_eval_batch_size=2, remove_unused_columns=False, dataloader_num_workers=0 if SMOKE else 2,
    )
    train_set, val_set = AnswerOnly(train, tok), AnswerOnly(val, tok)
    print(f"train examples: {len(train_set)} (skipped {train_set.skipped} too long); val: {len(val_set)}", flush=True)
    results["skipped_too_long"] = train_set.skipped
    trainer = Trainer(model=model, args=args, train_dataset=train_set,
                      eval_dataset=val_set, data_collator=collate(tok.pad_token_id))
    start = time.time()
    trainer.train()
    results["train_minutes"] = round((time.time() - start) / 60, 1)
    results["log"] = trainer.state.log_history
    model.save_pretrained(out_dir / "adapter")

    model.gradient_checkpointing_disable()
    model.config.use_cache = True
    results["finetuned"] = evaluate(model, tok, test, SYSTEM_SHORT, f"{name}-ft", out_dir)

    merged = model.merge_and_unload()
    merged = merged.to(torch.float16)
    merged.save_pretrained(out_dir / "merged", safe_serialization=True)
    tok.save_pretrained(out_dir / "merged")
    (out_dir / "results.json").write_text(json.dumps(results, indent=1, ensure_ascii=False), encoding="utf-8")
    del model, merged, trainer
    torch.cuda.empty_cache()
    return results


def to_gguf(name: str) -> None:
    """Convert a merged model to GGUF (f16, then 4-bit Q4_K_M) with llama.cpp."""
    llama = OUT / "llama.cpp"
    if not llama.exists():
        subprocess.run(["git", "clone", "--depth", "1", "https://github.com/ggml-org/llama.cpp", str(llama)], check=True)
        # Not llama.cpp's requirements file: it pins a CPU-only torch, which would replace the
        # GPU torch this run still needs for the next model. torch and transformers are here.
        subprocess.run([sys.executable, "-m", "pip", "install", "-q", str(llama / "gguf-py"), "sentencepiece", "protobuf"], check=True)
        subprocess.run(["cmake", "-B", "build", "-DGGML_CUDA=OFF", "-DLLAMA_CURL=OFF"], cwd=llama, check=True)
        subprocess.run(["cmake", "--build", "build", "--target", "llama-quantize", "-j", "4"], cwd=llama, check=True)
    merged = OUT / name / "merged"
    f16 = OUT / f"{name}-healthnexus-f16.gguf"
    q4 = OUT / f"healthnexus-med-{name.lower()}-q4_k_m.gguf"
    subprocess.run([sys.executable, str(llama / "convert_hf_to_gguf.py"), str(merged), "--outfile", str(f16), "--outtype", "f16"], check=True)
    subprocess.run([str(llama / "build" / "bin" / "llama-quantize"), str(f16), str(q4), "Q4_K_M"], check=True)
    f16.unlink()
    print("gguf:", q4, round(q4.stat().st_size / 1e6), "MB", flush=True)


def main() -> None:
    print("GPU:", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "none (CPU)", flush=True)
    train, val, test = read_jsonl(DATA / "train.jsonl"), read_jsonl(DATA / "val.jsonl"), read_jsonl(DATA / "test_prompts.jsonl")
    if SMOKE:
        train, val, test = train[:8], val[:4], test[:3]
    summary = {}
    for model_id in MODELS:
        name = model_id.split("/")[-1]
        try:
            summary[name] = run(model_id, train, val, test)
            if not SMOKE:
                to_gguf(name)
            shutil.rmtree(OUT / name / "merged", ignore_errors=True)
            shutil.rmtree(OUT / name / "ckpt", ignore_errors=True)
        except Exception:
            traceback.print_exc()
            summary[name] = {"error": traceback.format_exc()}
        (OUT / "summary.json").write_text(json.dumps(summary, indent=1, ensure_ascii=False, default=str), encoding="utf-8")
    shutil.rmtree(OUT / "llama.cpp", ignore_errors=True)
    print("done", flush=True)


if __name__ == "__main__":
    main()

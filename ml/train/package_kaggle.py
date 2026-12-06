"""Stage the Kaggle dataset and kernel folders under ml/outputs/ (not committed).

  outputs/kaggle_data/    train/val/test_prompts + rx_*.py + dataset-metadata.json (private)
  outputs/kaggle_kernel/  train_eval.py + kernel-metadata.json (GPU, internet on, private)

Then:
  kaggle datasets create -p ml/outputs/kaggle_data        (first time)
  kaggle datasets version -p ml/outputs/kaggle_data -m "..."   (later)
  kaggle kernels push -p ml/outputs/kaggle_kernel

Usage:  python ml/train/package_kaggle.py --user <kaggle-username>
"""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

ML = Path(__file__).resolve().parents[1]
DATASET_SLUG = "healthnexus-rx-data"
KERNEL_SLUG = "healthnexus-med-train"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--user", required=True)
    parser.add_argument("--models", default="Qwen/Qwen3-1.7B,Qwen/Qwen3-0.6B")
    args = parser.parse_args()

    data = ML / "outputs" / "kaggle_data"
    kernel = ML / "outputs" / "kaggle_kernel"
    for d in (data, kernel):
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)

    for name in ("train.jsonl", "val.jsonl", "test_prompts.jsonl"):
        shutil.copy(ML / "data" / name, data / name)
    for part in ("schema", "retrieval", "scoring"):
        shutil.copy(ML / "rx" / f"{part}.py", data / f"rx_{part}.py")
    (data / "dataset-metadata.json").write_text(json.dumps({
        "title": "HealthNexus Rx Parser Data",
        "id": f"{args.user}/{DATASET_SLUG}",
        "licenses": [{"name": "other"}],
        "description": "Synthetic Bangladeshi prescription lines (from the DGDA drug registry and the "
                       "Mendeley 'Medicinal Products in Bangladesh' dataset, CC BY 4.0) and a hand-written "
                       "test set. No patient data.",
    }, indent=1), encoding="utf-8")

    script = (ML / "train" / "train_eval.py").read_text(encoding="utf-8")
    script = script.replace(
        'MODELS = os.environ.get("HNX_MODELS", "Qwen/Qwen3-1.7B,Qwen/Qwen3-0.6B").split(",")',
        f'MODELS = os.environ.get("HNX_MODELS", "{args.models}").split(",")',
    )
    (kernel / "train_eval.py").write_text(script, encoding="utf-8")
    (kernel / "kernel-metadata.json").write_text(json.dumps({
        "id": f"{args.user}/{KERNEL_SLUG}",
        "title": "healthnexus-med-train",
        "code_file": "train_eval.py",
        "language": "python",
        "kernel_type": "script",
        "is_private": True,
        "enable_gpu": True,
        "enable_internet": True,
        "dataset_sources": [f"{args.user}/{DATASET_SLUG}"],
        "competition_sources": [],
        "kernel_sources": [],
    }, indent=1), encoding="utf-8")
    print("staged:", data, kernel)
    return 0


if __name__ == "__main__":
    sys.exit(main())

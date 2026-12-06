---
license: apache-2.0
language:
- en
- bn
base_model:
- Qwen/Qwen3-1.7B
- Qwen/Qwen3-0.6B
library_name: gguf
pipeline_tag: text-generation
tags:
- medical
- prescription
- bangladesh
- bangla
- information-extraction
- lora
- gguf
- rag
---

# HealthNexus-Med

Small models that read one line of a **Bangladeshi prescription** and return its fields as JSON:
brand, generic, strength, form, dose schedule (`1+0+1`), before/after food, days, ongoing and
as-needed. Lines may mix English, Bangla words, Bangla digits and common abbreviations
(BD, TDS, HS, SOS, pc/ac).

```
Tab. Napa 500mg — 1+1+1 — খাবারের পর — ৫ দিন
{"meds":[{"brand":"Napa","generic":"Paracetamol","strength":"500 mg","form":"Tablet",
  "schedule":[1,1,1],"timing":"after_food","days":5,"ongoing":false,"prn":false,"note":null}]}
```

Built for the HealthNexus BD health-record system, where it fills the doctor's prescription
form. **The doctor reviews every field before saving. This is not a medical device.**

## Files

| File | Base model | Size |
|---|---|---|
| `healthnexus-med-qwen3-1.7b-q4_k_m.gguf` | Qwen3-1.7B | 1.1 GB |
| `healthnexus-med-qwen3-0.6b-q4_k_m.gguf` | Qwen3-0.6B | 397 MB |
| `adapters/qwen3-1.7b/`, `adapters/qwen3-0.6b/` | LoRA adapters (PEFT) for the base models | 69 MB, 40 MB |

The GGUF files are the LoRA merged into the base model and quantised to Q4_K_M, for llama.cpp
on CPU.

## How it works

The model does not memorise brand names. A retrieval step first finds up to 8 candidate
medicines from the national drug list (DGDA registered drugs), using character-trigram
similarity. The model reads the line plus those candidates and copies brand and generic from
the matching candidate. If none matches, it keeps the brand as written and sets `generic` to
`null`. Every generic is then checked against the list again by the application.

## Prompt

Qwen3 chat format with thinking off. System message:

```
You read one line of a Bangladeshi prescription and return JSON only: {"meds":[{"brand","generic","strength","form","schedule","timing","days","ongoing","prn","note"}]}. Take brand and generic only from the candidates; if none matches, keep the brand as written and set generic to null.
```

User message (one candidate per line: `Name | generics | strengths | forms`):

```
Candidates:
- Napa | Paracetamol | 500 mg, 120 mg/5 ml | Tablet, Syrup
- Napa Extend | Paracetamol | 665 mg | Tablet

Line: Tab. Napa 500mg — 1+1+1 — খাবারের পর — ৫ দিন
```

The assistant turn starts with an empty think block (`<think>\n\n</think>\n\n`). Use greedy
decoding; a JSON grammar is recommended.

## Training

- **Data:** 1,500 generated prescription lines built from the drug list (1,493 used), 150 for
  validation. Labels come from the list, not from another model. No patient data.
- **Method:** LoRA r = 16, α = 32, dropout 0.05 on all attention and MLP projections (about 1% of
  weights), 3 epochs, learning rate 2e-4 (cosine), effective batch 16, loss on the answer only.
  One T4 GPU.

## Evaluation

157 hand-written test lines (171 medicines, 11 writing styles), never used for training.
A field counts only if it is exactly right. *Wrong generic* is the dangerous error (a wrong
medicine name); *not found* (`null`) is safe because the doctor fills it in.

| System | Valid JSON | Field accuracy | Medicine fully right | Wrong generic |
|---|---|---|---|---|
| Hand-written rules | 100% | 91.4% | 57.3% | 0.0% |
| Qwen3-0.6B, not fine-tuned | 100% | 57.2% | 1.8% | 68.4% |
| Qwen3-1.7B, not fine-tuned | 100% | 79.1% | 18.7% | 13.5% |
| **HealthNexus-Med 0.6B** | 100% | 91.5% | 50.9% | 0.6% |
| **HealthNexus-Med 1.7B** | 100% | 93.0% | 60.8% | 0.6% |
| Gemini 3.1 flash-lite | 100% | 93.4% | 62.6% | 4.7% |

Weakest field: the dose schedule (1.7B 86.5%, 0.6B 72.5%, Gemini 95.3%). Brands written in
Bangla script are often not found by retrieval (about 66% field accuracy for every system).

## Limits

- Typed text only, one line at a time; no handwriting or images.
- The test set and the training-data generator were written by the same person, and the test
  answers have not yet been reviewed by a clinician.
- Brands outside the DGDA list, or written in Bangla script, may not be found.
- Not for use without a qualified person checking the output.

## Licence and data

Model weights: Apache-2.0, like the Qwen3 base models.
Drug list: DGDA registered drug products (Government of Bangladesh, curated by DGHS) and
*Medicinal Products in Bangladesh* (Mendeley Data, DOI 10.17632/zhtvkny53n.1, CC BY 4.0).

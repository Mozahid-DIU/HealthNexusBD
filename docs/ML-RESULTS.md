# HealthNexus-Med: evaluation results

> How well our fine-tuned model reads Bangladeshi prescription lines, compared with a
> rule-based parser, the same models before fine-tuning, and Gemini. All numbers come from
> one fixed, hand-written test set that was never used for training.
> Plan and design: `docs/PLAN-v2.md` §4. Code and data: `ml/`.

## 1. The task

A doctor types one prescription line the way it is written in Bangladesh. The system turns it
into fields that are saved with the prescription and shown to the patient as a schedule.

```
Tab. Napa 500mg — 1+1+1 — খাবারের পর — ৫ দিন
→ brand Napa · generic Paracetamol · 500 mg · Tablet · schedule 1+1+1 · after food · 5 days
```

The model never has to remember ~25,000 brands. A retrieval step first finds up to 8
candidate medicines from the national drug list; the model picks from those and copies the
generic name from the list (retrieval-augmented generation).

## 2. Setup

| Item | Detail |
|---|---|
| Drug list | 50,973 products → 25,628 brands. DGDA registered drugs (DGHS terminology server) + Mendeley *Medicinal Products in Bangladesh* (CC BY 4.0). Sources: `ml/data/SOURCES.md` |
| Retrieval | Character-trigram word similarity (the same measure as Postgres `pg_trgm`), min score 0.5, top 8. Runs in memory in the backend (`backend/src/services/rx/retrieval.ts`), checked line-for-line against the Python version |
| Training data | 1,500 generated lines (1,493 used; 7 longer than 1,024 tokens skipped), 150 validation lines. Generic labels come from the drug list, not from a model |
| Test set | 157 hand-written lines, 171 medicines, 11 styles (tags). Written in styles the generator does not produce; no test line appears in training (`ml/data/test_cases.py`) |
| Base models | Qwen3-1.7B and Qwen3-0.6B (Apache-2.0), chat format, thinking off |
| Fine-tuning | LoRA r = 16, α = 32, dropout 0.05, all attention + MLP projections (1.0% of weights trained). 3 epochs, lr 2e-4 cosine, effective batch 16, loss on the answer only. One Colab T4 GPU |
| Decoding | Greedy (temperature 0), JSON output. Base models get the long prompt with a worked example; fine-tuned models get the short prompt |
| Gemini | `gemini-3.1-flash-lite`, same candidates, long prompt, temperature 0, JSON mode |
| Rules | Hand-written parser in the backend (`backend/src/services/rx/rules.ts`), same candidates |

**Metrics.** A field counts as right only if it matches exactly after normalisation (brand,
generic, strength, form, schedule, food timing, days, ongoing, as-needed).
*Field accuracy* is the average over those nine fields. *Medicine exact* means every field of
one medicine is right. *Wrong generic* is the share of medicines given a generic name that is
not the correct one; this is the dangerous error. *Unknown generic* means the system said
"not found" (`null`), which is safe: the doctor fills it in.

## 3. Results

### 3.1 Main comparison

| System | Valid JSON | Field accuracy | Medicine exact | Wrong generic ⚠ | Unknown generic | Time / line |
|---|---|---|---|---|---|---|
| Rules (hand-written) | 100% | 91.4% | 57.3% | **0.0%** | 14.6% | 12 ms (CPU) |
| Qwen3-0.6B, before fine-tuning | 100% | 57.2% | 1.8% | 68.4% | 8.2% | 0.49 s (T4 GPU) |
| Qwen3-1.7B, before fine-tuning | 100% | 79.1% | 18.7% | 13.5% | 2.9% | 0.74 s (T4 GPU) |
| **HealthNexus-Med 0.6B** | 100% | 91.5% | 50.9% | **0.6%** | 7.6% | 0.75 s (T4 GPU) |
| **HealthNexus-Med 1.7B** | 100% | 93.0% | 60.8% | **0.6%** | 8.8% | 0.87 s (T4 GPU) |
| Gemini 3.1 flash-lite | 100% | **93.4%** | **62.6%** | 4.7% | 11.7% | 1.72 s (API, median) |

GPU times are for evaluation on Colab, not the served speed. The served model runs 4-bit on a
CPU server; its speed and an end-to-end check are in §6.

### 3.2 Per field

| Field | Rules | 0.6B base | 0.6B ours | 1.7B base | 1.7B ours | Gemini |
|---|---|---|---|---|---|---|
| Brand | 84.2 | 26.3 | **89.5** | 80.1 | 87.7 | 88.9 |
| Generic | 85.4 | 23.4 | **91.8** | 83.6 | 90.6 | 83.6 |
| Strength | 81.9 | 71.3 | **90.6** | 77.8 | 89.5 | 85.4 |
| Form | 91.8 | 76.0 | **97.1** | 83.0 | 94.7 | 90.6 |
| Schedule (1+0+1) | 91.2 | 43.9 | 72.5 | 64.9 | 86.5 | **95.3** |
| Food timing | 97.7 | 29.2 | 95.3 | 56.1 | 98.8 | **99.4** |
| Days | 95.3 | 67.8 | 91.8 | 87.7 | 94.2 | **97.7** |
| Ongoing | 97.7 | 87.1 | 97.1 | 86.0 | 97.7 | **100.0** |
| As needed (SOS) | 97.1 | 89.5 | 97.7 | 93.0 | 97.7 | **100.0** |

### 3.3 Per writing style (field accuracy, %)

| Style (tag) | Rules | 0.6B ours | 1.7B ours | Gemini |
|---|---|---|---|---|
| basic | 98.1 | 97.8 | 97.8 | **99.6** |
| english sentences | 87.4 | 91.9 | 90.4 | **93.3** |
| bangla words | 95.6 | 92.6 | 96.3 | **97.8** |
| abbreviations | 97.8 | 88.9 | 93.3 | **98.5** |
| typos | 67.4 | **94.1** | 91.9 | 85.2 |
| several medicines | **97.0** | 96.2 | 96.6 | **97.0** |
| liquids | 94.4 | 91.1 | **95.6** | 90.0 |
| other forms | **94.1** | 86.7 | 91.1 | 91.9 |
| as needed | **98.6** | 91.7 | **98.6** | 94.4 |
| bangla-script brand | 66.7 | 65.6 | 66.7 | **68.9** |
| hard | **93.5** | 91.7 | 92.6 | **93.5** |

Retrieval found the right medicine among its 8 candidates for 160 of 171 test medicines
(**recall@8 = 93.6%**). 10 of the 11 misses are brands written in Bangla script, which is why
every system scores lowest on that style.

## 4. Findings

1. **Fine-tuning works.** The 1.7B model rose from 79.1% to 93.0% field accuracy and from
   18.7% to 60.8% fully-correct medicines. The 0.6B model rose from 57.2% to 91.5%.
2. **Close to Gemini, with fewer dangerous errors.** Our 1.7B model is 0.4 points below Gemini
   on field accuracy, but gives a wrong generic name for 0.6% of medicines (1 of 171) against
   Gemini's 4.7%. When unsure, it says "not found" instead of guessing.
3. **Robust to typos.** On misspelt lines the fine-tuned models (92–94%) beat both the rules
   (67%) and Gemini (85%).
4. **Weakest field: the schedule.** Gemini (95.3%) and the rules (91.2%) read `1+0+1`-style
   patterns better than our models (86.5% and 72.5%). This is the main thing to improve
   next, with more varied schedule examples in the training data.
5. **The rules parser is a strong baseline** on this test set (91.4%, no wrong generics). It
   stays in the system as the last fallback. See the caveat in §7.
6. **Size.** The 0.6B model is 1.5 points below the 1.7B model overall and a third of its size
   (397 MB vs 1.1 GB as 4-bit files), which matters on a free CPU server.

## 5. Go-live check

The plan (`PLAN-v2.md` §4) allows our model to be the first choice in the live system only if:

| Condition | 1.7B | 0.6B |
|---|---|---|
| Valid JSON ≥ 99% | 100% ✓ | 100% ✓ |
| Field accuracy no more than 3 points below Gemini (93.4%) | 93.0% (−0.4) ✓ | 91.5% (−1.9) ✓ |

Both pass. The 1.7B model is served (§6). In the live
system the order is HealthNexus-Med → Gemini → rules; whichever answers, every generic is
checked against the drug list, and the doctor reviews every field before saving.

## 6. Served speed and end-to-end check

**Hosting.** Hugging Face no longer allows Docker Spaces on its free CPU tier (creating one
returned *402: requires a PRO subscription*, 2026-12-06). The server (`ml/serve/app.py`) runs
instead on **Modal** (`ml/serve/modal_app.py`): a CPU container that starts on the first
request and stops after 2 idle minutes, paid per second from Modal's free monthly credit.
Both GGUF files are baked into the image.

**Speed per setup** (10 test lines each, median time per line measured from Bangladesh,
network round trip of about 1.2 s included):

| Model | CPU cores | JSON grammar | Time per line |
|---|---|---|---|
| 0.6B | 2 | on | 5.7 s |
| 0.6B | 2 | off | 3.6 s |
| 0.6B | 4 | on | 4.9 s |
| 1.7B | 4 | on | 5.3 s |
| **1.7B** | **4** | **off** | **4.3 s** (chosen) |

The JSON grammar costs 1–2 s per line and is not needed: the fine-tuned model gave valid JSON
on every test line without it, and the backend validates every answer anyway. The 1.7B model
was chosen for its better schedule accuracy (86.5% vs 72.5%).

**End-to-end check.** The whole production chain was run on the 157 test lines exactly as the
doctor's quick entry runs it: the backend's own retrieval (TypeScript), the model on Modal
(4-bit), the fallback to Gemini, and the final drug-list check
(`ml/eval/run_system.ts`, results in `ml/results/score_system-modal-1.7b.json`).

| | Result |
|---|---|
| Answered by HealthNexus-Med | 154 of 157 lines (3 fell back to Gemini) |
| Valid JSON | 100% |
| Field accuracy | 92.1% |
| Medicine fully right | 56.7% |
| Wrong generic ⚠ | 0.6% |
| Time per line | median 4.5 s, 90th percentile 6.7 s, max 12.2 s |

The three fallbacks: the first line (the server was starting, a cold start), one line with
three medicines that took longer than the backend's 10-second limit, and one answer the
backend rejected. In each case Gemini answered and the doctor saw no error.

Field accuracy is 0.9 points below the GPU evaluation in §3 (92.1% vs 93.0%). The likely cause
is quantisation: the served model has 4-bit weights, while §3 used the 16-bit model. The drop is largest on long
English sentences (91.9% → 84.4%). The wrong-generic rate is unchanged at 0.6%.

**Cost.** The chosen setup costs about $0.21 per running hour. One doctor session (start,
a few lines, 2 idle minutes) is about one cent; this whole 157-line check cost about 4 cents.

## 7. Limits (threats to validity)

- **One author.** The test lines, the rules parser and the training-data generator were all
  written by the project author. The test set was written in different styles from the
  generator on purpose, but the rules may still suit it better than real prescriptions.
- **Not yet checked by a doctor.** Every test brand and generic was checked against the
  DGDA list. A clinician's review of the test set is still open.
- **Small test set.** 157 lines: a difference of one or two points between systems is within
  noise. The large gaps (before vs after fine-tuning, wrong-generic rates) are not.
- **Typed text only.** Handwritten prescriptions (images) are out of scope.
- **Two training runs.** The model was trained twice with the same data and settings. The
  numbers above are from the second run, whose model files are the ones published. The
  first run gave 92.7% (1.7B) and 91.7% (0.6B) field accuracy, so the result repeats within
  0.3 points; its wrong-generic rate was 1.2% and 0.6%
  (`ml/results/score_*-ft-run3.json`, copied from that run's printed output).
- **Not a medical device.** The model fills a form; the doctor confirms it.

## 8. Reproduce

```
ml/data/scripts/fetch_dgda.py          # download the DGDA list
ml/data/scripts/build_drug_list.py     # merge sources → data/drugs.csv
ml/data/scripts/make_dataset.py        # training and validation lines
ml/data/scripts/build_test_set.py      # test set from test_cases.py
ml/data/scripts/make_test_prompts.py   # add retrieval candidates
ml/train/train_eval.py                 # base eval → LoRA → fine-tuned eval → 4-bit GGUF (GPU)
ml/eval/eval_gemini.py                 # Gemini baseline
cd backend && npx tsx ../ml/eval/run_rules.ts   # rules baseline
ml/eval/score_preds.py                 # scores → ml/results/
python -m modal deploy ml/serve/modal_app.py      # serve the model
cd backend && npx tsx ../ml/eval/run_system.ts modal-1.7b   # end-to-end check
```

Scores for every system are in `ml/results/score_*.json`.

## 9. Ask the chart (Phase 4)

A doctor with an active session asks about one patient in Bangla or English. The answer
comes only from that patient's profile, visits, prescriptions and lab report text, with a
numbered source after every point, or says the record has nothing on it.

**How it works.** The record is cut into de-identified pieces (`backend/src/modules/doctor/chart/`).
Pieces are ranked two ways and the lists fused (reciprocal rank fusion): by words (BM25,
written for this project) and by meaning (`gemini-embedding-001`, multilingual). Only the
embedding of each piece is stored (`record_chunks`), never its text. Gemini writes the answer
from the top 6 pieces; the backend removes any citation number that points at no source and
treats an answer with no valid source as "not in the record".

**Evaluation** (`ml/eval/eval_chart.ts`, questions in `ml/eval/chart_questions.json`): 42
questions about the 8 seeded demo patients, 7 in Bangla. 34 are answered by the record, each
with its correct source(s) marked; 8 are not (e.g. "Has the patient had a heart attack?").

| Measure | Result |
|---|---|
| Correct source in the top 5, words only (BM25) | 76.5% |
| Correct source in the top 5, words + meaning | **100%** |
| Answerable questions answered with a correct source | **100%** (34 / 34) |
| Unanswerable questions answered "not in the record" | **100%** (8 / 8) |
| Answers written by the AI (not the search-only fallback) | 100% |
| Median time to write an answer | 1.0 s |

Words alone missed mostly Bangla questions and different wording ("blood pressure" against a
note that says "BP 150/95"); meaning found all of them.

One rule mattered for honesty. Before it, questions such as "Does the patient have diabetes?"
were sometimes answered "No [1]", citing the profile's list of conditions (62.5–87.5% honest
across two runs). Something missing from a record is not evidence that it is absent, so the
model is now told never to answer "no" from silence, only when a source says so (for example
"no known allergies"). With that rule all 8 were answered "not in the record", and the 34
answerable questions still all had a correct source.

**Bangla answers (fixed 2026-12-07):** Gemini often numbers sources in Bangla digits ("[১][২]"); these were not recognised, so correct Bangla answers were turned into "not in the record". Bangla-digit markers are now read, and the model is asked for English digits. A re-run on a day when Gemini's first model was overloaded (3 of 42 questions fell back to search-only) still gave a correct source for every answerable question the AI wrote (32/32) and "not in the record" for every unanswerable one (7/7); "not in the record" now comes as one sentence about the question, in its language.

**Hardening after code review:** the doctor's question is de-identified too (a name or UHID
typed into it never reaches Gemini); source text and the question are fenced as data, not
instructions; an uncited line is dropped; at most 300 pieces and 4 PDFs at a time per
question; after an embedding failure, words alone are used for a minute; the limit is 30
questions per 15 minutes per doctor.

**Limits.** The seeded record is small (1–2 visits per patient), so finding the right piece is
easier than in a long real history; the lab report PDFs in the seed are placeholders, so lab
text was not tested here. The question set was written by the project author. Retrieved text
goes to Gemini after de-identification; identity hidden inside free text cannot be ruled out.

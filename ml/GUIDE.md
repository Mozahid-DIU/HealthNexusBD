# HealthNexus-Med: how a prescription line is labelled

The rules every correct answer follows: in the synthetic training data
(`data/scripts/make_dataset.py`), the hand-written test set (`data/test_cases.py`) and the
scorer (`rx/scoring.py`). The output contract is `rx/schema.py`.

## Output

One object per medicine on the line, in the order written:

```json
{"meds":[{"brand":"Napa","generic":"Paracetamol","strength":"500 mg","form":"Tablet",
          "schedule":[1,1,1],"timing":"after_food","days":5,"ongoing":false,"prn":false,"note":null}]}
```

| Field | Rule | Examples |
|---|---|---|
| `brand` | The drug-list name of the matching candidate. If no candidate matches, the brand as written. | `Seclo-20` → `Seclo`; `Nappa` → `Napa` (when retrieved) |
| `generic` | Copied from the matching candidate (its first, primary medicine unless the line says otherwise). `null` when no candidate matches: never recalled from memory. | `Napa` → `Paracetamol` |
| `strength` | As written, with its unit. A bare number takes the unit from the candidate's strengths. `null` when not written. | `500mg` → `500 mg`; `Seclo 20` → `20 mg`; `5/20` → `5 mg + 20 mg` |
| `form` | Only when written, as one of Tablet, Capsule, Syrup, Suspension, Injection, Drops, Cream, Ointment, Gel, Inhaler, Spray, Sachet, Suppository. "1 tablet" counts as written. | `Tab.` → Tablet; `Syp.` → Syrup; `E/D` → Drops |
| `schedule` | Doses per time of day: three slots (morning, noon, night), or four for four times a day. `null` when no frequency is given. | `1+0+1` → `[1,0,1]`; BD / দিনে ২ বার / 12 hourly → `[1,0,1]`; TDS / 8 hourly → `[1,1,1]`; QID / 6 hourly → `[1,1,1,1]`; OD / daily / সকালে → `[1,0,0]`; HS / রাতে / bedtime → `[0,0,1]`; `½` → 0.5; `২ চামচ দিনে ৩ বার` → `[2,2,2]` |
| `timing` | `after_food`: খাবার পরে, ভরা পেটে, after meal, pc, after breakfast. `before_food`: খাবার আগে, খালি পেটে, before meal, ac. Otherwise `null`. | |
| `days` | Course length in days. 1 week = 7, 1 month = 30. `x/7` = days, `x/52` = weeks, `x/12` = months. `null` when not given or ongoing. | `৫ দিন` → 5; `2 weeks` → 14; `3/7` → 3 |
| `ongoing` | `true` for চলবে, continue, cont., সারা জীবন. | |
| `prn` | `true` when taken only as needed: প্রয়োজনে, SOS, prn, জ্বর হলে, if pain, when breathless. | |
| `note` | A short leftover instruction (route, condition, taper). Not scored. | `IV`, `জ্বর হলে`, `then 1+1+1 × 5 days` |

## Identity rules used in scoring

- **Brand:** the same brand when the names match after dropping strength numbers and trailing form words (`Seclo-20` = `SECLO capsule`). Letters still count: `B-Cef` is not `Cef`.
- **Generic:** the same medicine regardless of salt or ingredient order (`Cetirizine Hydrochloride` = `Cetirizine Dihydrochloride`, `Paracetamol + Caffeine` = `Caffeine + Paracetamol`).
- **Strength:** compared without spaces, with `gm` = `g`.

## Why generic is scored three ways

Saying `null` ("I don't know") is safe: the doctor fills it in. Naming the wrong medicine is not.
The scorer therefore reports right, unknown and **wrong** generics separately, and the backend
replaces any generic the drug list does not give for that brand.

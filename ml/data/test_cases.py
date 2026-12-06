"""The hand-written test set: prescription lines and their correct answers.

Written by hand, in styles the training generator does NOT produce (full English sentences,
"Rx:", arrows, "every 8 hours", "after breakfast", Bangla-script brand names, hyphenated
brand-strengths, unusual spacing), so the score measures generalisation, not template recall.

Every brand was checked against the DGDA list (scripts/build_test_set.py fails if one is
missing). `generic` is filled from the list unless given; build_test_set.py prints them all
for a manual read-through. Labelling rules: ../GUIDE.md.

Never used for training.
"""

from __future__ import annotations

from typing import Any


def M(brand: str, strength: str | None = None, form: str | None = None, schedule: list[float] | None = None,
      timing: str | None = None, days: int | None = None, ongoing: bool = False, prn: bool = False,
      note: str | None = None, generic: str | None = "AUTO") -> dict[str, Any]:
    return {"brand": brand, "generic": generic, "strength": strength, "form": form, "schedule": schedule,
            "timing": timing, "days": days, "ongoing": ongoing, "prn": prn, "note": note}


A, B = "after_food", "before_food"

CASES: list[tuple[str, str, list[dict[str, Any]]]] = [
    # (tag, line, expected) — tags: basic, english, bangla, abbrev, typo, multi, liquid, other, prn, bn_script, hard

    # --- basic BD style, written differently from the generator ---
    ("basic", "Tab. Napa 500mg — 1+1+1 — খাবারের পর — ৫ দিন", [M("Napa", "500 mg", "Tablet", [1, 1, 1], A, 5)]),
    ("basic", "Cap. Seclo-20 (১+০+১) খাবারের আধা ঘণ্টা আগে, ১৪ দিন", [M("Seclo", "20 mg", "Capsule", [1, 0, 1], B, 14)]),
    ("basic", "Rx: Tab Fexo 120mg, ০+০+১, ১০ দিন", [M("Fexo", "120 mg", "Tablet", [0, 0, 1], None, 10)]),
    ("basic", "Tab Montair 10mg ......... 0+0+1 ......... চলবে", [M("Montair", "10 mg", "Tablet", [0, 0, 1], None, None, True)]),
    ("basic", "Tab. Amdocal 5 → 1+0+0 → cont.", [M("Amdocal", "5 mg", "Tablet", [1, 0, 0], None, None, True)]),
    ("basic", "Cap. Sergel 20 mg 1-0-1 before meal × 1 month", [M("Sergel", "20 mg", "Capsule", [1, 0, 1], B, 30)]),
    ("basic", "Tab. Alatrol 10 mg 0+0+1 × 7 days", [M("Alatrol", "10 mg", "Tablet", [0, 0, 1], None, 7)]),
    ("basic", "Tab. Osartil 50 1+0+0 (চলবে)", [M("Osartil", "50 mg", "Tablet", [1, 0, 0], None, None, True)]),
    ("basic", "Tab Ecosprin 75 0+1+0 খাবারের পরে, চলবে", [M("Ecosprin", "75 mg", "Tablet", [0, 1, 0], A, None, True)]),
    ("basic", "Tab. Atova 10mg 0+0+1 — ৩ মাস", [M("Atova", "10 mg", "Tablet", [0, 0, 1], None, 90)]),
    ("basic", "Tab. Comet 500mg 1+0+1 খাবারের সাথে/পরে — চলবে", [M("Comet", "500 mg", "Tablet", [1, 0, 1], A, None, True)]),
    ("basic", "Tab. Secrin 2mg ১+০+০ সকালে খাবারের ১৫ মিনিট আগে", [M("Secrin", "2 mg", "Tablet", [1, 0, 0], B)]),
    ("basic", "Tab Thyrox 50 mcg 1+0+0 খালি পেটে — চলবে", [M("Thyrox", "50 mcg", "Tablet", [1, 0, 0], B, None, True)]),
    ("basic", "Tab. Bisocor 2.5 mg ১+০+০ চলবে", [M("Bisocor", "2.5 mg", "Tablet", [1, 0, 0], None, None, True)]),
    ("basic", "Tab. Clopid 75mg 0+1+0 after lunch, continue", [M("Clopid", "75 mg", "Tablet", [0, 1, 0], A, None, True)]),
    ("basic", "Cap. Doxicap 100 mg ১+০+১ ভরা পেটে ৭ দিন", [M("Doxicap", "100 mg", "Capsule", [1, 0, 1], A, 7)]),
    ("basic", "Cap Fluclox 500 1+1+1+1 খাবারের ১ ঘণ্টা আগে x 7 days", [M("Fluclox", "500 mg", "Capsule", [1, 1, 1, 1], B, 7)]),
    ("basic", "Tab. Kilbac 500mg 1+0+1 pc x 7d", [M("Kilbac", "500 mg", "Tablet", [1, 0, 1], A, 7)]),
    ("basic", "Tab. Linita 5mg 1+0+0 cont", [M("Linita", "5 mg", "Tablet", [1, 0, 0], None, None, True)]),
    ("basic", "Tab Rosutin 10 0+0+1 for 3 months", [M("Rosutin", "10 mg", "Tablet", [0, 0, 1], None, 90)]),
    ("basic", "Tab. Imotil 2mg — প্রতিবার পাতলা পায়খানার পর ১টা", [M("Imotil", "2 mg", "Tablet", None, None, None, False, True, "প্রতিবার পাতলা পায়খানার পর")]),
    ("basic", "Tab. Tory 90 mg 1+0+0 খাবারের পর ৫ দিন", [M("Tory", "90 mg", "Tablet", [1, 0, 0], A, 5)]),
    ("basic", "Tab Normens 5mg 1+0+1 — ১০ দিন", [M("Normens", "5 mg", "Tablet", [1, 0, 1], None, 10)]),
    ("basic", "Tab. Pantonix 40 mg 1+0+1 খাবারের ৩০ মিনিট পূর্বে ২ সপ্তাহ", [M("Pantonix", "40 mg", "Tablet", [1, 0, 1], B, 14)]),
    ("basic", "Cap Probitor 20 1+0+0 খালিপেটে চলবে", [M("Probitor", "20 mg", "Capsule", [1, 0, 0], B, None, True)]),
    ("basic", "Tab. Napa Extend 665mg 1+0+1 খাবার পর ৩ দিন", [M("Napa Extend", "665 mg", "Tablet", [1, 0, 1], A, 3)]),
    ("basic", "Tab. Monas 10 ০+০+১ ১ মাস", [M("Monas", "10 mg", "Tablet", [0, 0, 1], None, 30)]),
    ("basic", "Tab. Glucomin 850mg 1+0+1 with meal — চলবে", [M("Glucomin", "850 mg", "Tablet", [1, 0, 1], A, None, True)]),
    ("basic", "Tab Rupa 10 mg 0+0+1 14 days", [M("Rupa", "10 mg", "Tablet", [0, 0, 1], None, 14)]),
    ("basic", "Tab. Deslor 5 mg ০+০+১ ১৫ দিন", [M("Deslor", "5 mg", "Tablet", [0, 0, 1], None, 15)]),

    # --- English sentences ---
    ("english", "Napa 500 mg, 1 tablet three times a day after food for 5 days", [M("Napa", "500 mg", "Tablet", [1, 1, 1], A, 5)]),
    ("english", "Seclo 20 mg capsule twice a day before meals for two weeks", [M("Seclo", "20 mg", "Capsule", [1, 0, 1], B, 14)]),
    ("english", "Fexo 120 one tablet at bedtime for 10 days", [M("Fexo", "120 mg", "Tablet", [0, 0, 1], None, 10)]),
    ("english", "Azithrocin 500 mg once daily for 3 days", [M("Azithrocin", "500 mg", None, [1, 0, 0], None, 3)]),
    ("english", "Take Montair 10 every night, continue", [M("Montair", "10 mg", None, [0, 0, 1], None, None, True)]),
    ("english", "Amodis 400 mg every 8 hours after meals for 7 days", [M("Amodis", "400 mg", None, [1, 1, 1], A, 7)]),
    ("english", "Ciprocin 500 every 12 hours x 5 days", [M("Ciprocin", "500 mg", None, [1, 0, 1], None, 5)]),
    ("english", "Tory 120 one tab after breakfast for 5 days", [M("Tory", "120 mg", "Tablet", [1, 0, 0], A, 5)]),
    ("english", "Amdocal 5 mg one tablet every morning, to continue", [M("Amdocal", "5 mg", "Tablet", [1, 0, 0], None, None, True)]),
    ("english", "Maxpro 40 mg one capsule daily before breakfast for 4 weeks", [M("Maxpro", "40 mg", "Capsule", [1, 0, 0], B, 28)]),
    ("english", "Cef-3 400 mg one capsule once a day after food for 7 days", [M("Cef-3", "400 mg", "Capsule", [1, 0, 0], A, 7)]),
    ("english", "Emistat 8 mg tablet when vomiting, maximum three a day", [M("Emistat", "8 mg", "Tablet", None, None, None, False, True, "when vomiting, maximum three a day")]),
    ("english", "Rolac 10 mg one tablet if severe pain", [M("Rolac", "10 mg", "Tablet", None, None, None, False, True, "if severe pain")]),
    ("english", "Alben 400 single dose at night, repeat after 2 weeks", [M("Alben", "400 mg", None, [0, 0, 1], None, 1, False, False, "repeat after 2 weeks")]),
    ("english", "Nexum 20 mg twice daily 30 minutes before food for 1 month", [M("Nexum", "20 mg", None, [1, 0, 1], B, 30)]),

    # --- Bangla wording ---
    ("bangla", "নাপা নয়, Tab. Ace 500 — দিনে ৩ বার খাবারের পর ৩ দিন", [M("Ace", "500 mg", "Tablet", [1, 1, 1], A, 3)]),
    ("bangla", "Tab. Fexo 120 — রাতে ঘুমানোর আগে ১টা — ১৫ দিন", [M("Fexo", "120 mg", "Tablet", [0, 0, 1], None, 15)]),
    ("bangla", "Cap. Seclo 20 সকালে ও রাতে খাবারের আগে ১টা করে ১ মাস", [M("Seclo", "20 mg", "Capsule", [1, 0, 1], B, 30)]),
    ("bangla", "Tab Alatrol প্রতিদিন রাতে ১টা ৭ দিন", [M("Alatrol", None, "Tablet", [0, 0, 1], None, 7)]),
    ("bangla", "Tab. Napa 500 জ্বর ১০২ এর বেশি হলে ১টা, ৬ ঘণ্টা পর পর", [M("Napa", "500 mg", "Tablet", [1, 1, 1, 1], None, None, False, True, "জ্বর ১০২ এর বেশি হলে")]),
    ("bangla", "Tab. Amdocal 5 সকালে নাস্তার পর ১টা, সারা জীবন", [M("Amdocal", "5 mg", "Tablet", [1, 0, 0], A, None, True)]),
    ("bangla", "ট্যাব. Monas 10 রাতে ১টা — এক মাস", [M("Monas", "10 mg", "Tablet", [0, 0, 1], None, 30)]),
    ("bangla", "ক্যাপ. Esonix 20 সকালে নাস্তার আগে ১টা — ২ সপ্তাহ", [M("Esonix", "20 mg", "Capsule", [1, 0, 0], B, 14)]),
    ("bangla", "Tab Secrin 1 সকালে খাবারের আগে আধা টা — চলবে", [M("Secrin", "1 mg", "Tablet", [0.5, 0, 0], B, None, True)]),
    ("bangla", "Tab. Comet 500 দুপুরে ও রাতে খাবারের পর ১টা করে", [M("Comet", "500 mg", "Tablet", [0, 1, 1], A)]),
    ("bangla", "Tab Thyrox 25 প্রতিদিন সকালে খালি পেটে ১টা, চলবে", [M("Thyrox", "25 mcg", "Tablet", [1, 0, 0], B, None, True)]),
    ("bangla", "Tab. Disopan 0.5 mg রাতে ১টা — ১০ দিন, তারপর বন্ধ", [M("Disopan", "0.5 mg", "Tablet", [0, 0, 1], None, 10)]),
    ("bangla", "Tab. Ecosprin 75 দুপুরের খাবারের পর ১টা — আজীবন", [M("Ecosprin", "75 mg", "Tablet", [0, 1, 0], A, None, True)]),
    ("bangla", "Tab Oradexon 0.5mg ১+১+১ খাবার পর ৫ দিন তারপর ১+০+১ ৫ দিন", [M("Oradexon", "0.5 mg", "Tablet", [1, 1, 1], A, 5, False, False, "তারপর ১+০+১ ৫ দিন")]),
    ("bangla", "Tab. Folison 5mg সকালে ১টা ৩ মাস", [M("Folison", "5 mg", "Tablet", [1, 0, 0], None, 90)]),

    # --- abbreviations ---
    ("abbrev", "Tab. Napa 500 1 TDS pc x 3/7", [M("Napa", "500 mg", "Tablet", [1, 1, 1], A, 3)]),
    ("abbrev", "Cap Seclo 20 1 BD ac x 2/52", [M("Seclo", "20 mg", "Capsule", [1, 0, 1], B, 14)]),
    ("abbrev", "Tab Fexo 180 1 OD x 10/7", [M("Fexo", "180 mg", "Tablet", [1, 0, 0], None, 10)]),
    ("abbrev", "Tab Montair 10 1 HS x 1/12", [M("Montair", "10 mg", "Tablet", [0, 0, 1], None, 30)]),
    ("abbrev", "Cap. Moxacil 500 1 tds x 5d", [M("Moxacil", "500 mg", "Capsule", [1, 1, 1], None, 5)]),
    ("abbrev", "Tab Ciprocin 500 bid pc 7d", [M("Ciprocin", "500 mg", "Tablet", [1, 0, 1], A, 7)]),
    ("abbrev", "Tab. Filmet 400 1 tid pc 7 days", [M("Filmet", "400 mg", "Tablet", [1, 1, 1], A, 7)]),
    ("abbrev", "Tab Omidon 10 1 tds ac 7d", [M("Omidon", "10 mg", "Tablet", [1, 1, 1], B, 7)]),
    ("abbrev", "Tab. Histacin 4 mg 1 qds × 5 days", [M("Histacin", "4 mg", "Tablet", [1, 1, 1, 1], None, 5)]),
    ("abbrev", "Tab. Napa 1 gm 1 qid prn fever", [M("Napa", "1 gm", "Tablet", [1, 1, 1, 1], None, None, False, True, "fever")]),
    ("abbrev", "Tab. Rivotril 0.5 1 hs x 2/52", [M("Rivotril", "0.5 mg", "Tablet", [0, 0, 1], None, 14)]),
    ("abbrev", "Tab Sedil 5mg ½ HS × 7d", [M("Sedil", "5 mg", "Tablet", [0, 0, 0.5], None, 7)]),
    ("abbrev", "Tab Neoceptin R 150 1 bd ac x 2 wks", [M("Neoceptin R", "150 mg", "Tablet", [1, 0, 1], B, 14)]),
    ("abbrev", "Tab. Tofen 1 mg 1 hs x 1 month", [M("Tofen", "1 mg", "Tablet", [0, 0, 1], None, 30)]),
    ("abbrev", "Tab. Scabo 6mg 2 tabs stat, repeat after 7 days", [M("Scabo", "6 mg", "Tablet", [2, 0, 0], None, 1, False, False, "repeat after 7 days")]),

    # --- misspelled brands ---
    ("typo", "Tab. Nappa 500 1+1+1 খাবার পর ৫ দিন", [M("Napa", "500 mg", "Tablet", [1, 1, 1], A, 5)]),
    ("typo", "Cap. Secclo 20 1+0+1 খাবারের আগে ১ মাস", [M("Seclo", "20 mg", "Capsule", [1, 0, 1], B, 30)]),
    ("typo", "Tab. Montiar 10 0+0+1 চলবে", [M("Montair", "10 mg", "Tablet", [0, 0, 1], None, None, True)]),
    ("typo", "Tab Fexxo 120 0+0+1 10 দিন", [M("Fexo", "120 mg", "Tablet", [0, 0, 1], None, 10)]),
    ("typo", "Tab. Alatral 10 0+0+1 ৭ দিন", [M("Alatrol", "10 mg", "Tablet", [0, 0, 1], None, 7)]),
    ("typo", "Tab. Azithrosin 500 1+0+0 খাবারের ১ ঘণ্টা আগে ৫ দিন", [M("Azithrocin", "500 mg", "Tablet", [1, 0, 0], B, 5)]),
    ("typo", "Cap Losectill 20 1+0+1 ac 14 days", [M("Losectil", "20 mg", "Capsule", [1, 0, 1], B, 14)]),
    ("typo", "Tab. Amdocall 5 1+0+0 চলবে", [M("Amdocal", "5 mg", "Tablet", [1, 0, 0], None, None, True)]),
    ("typo", "Tab Osartill 50 1+0+0 cont", [M("Osartil", "50 mg", "Tablet", [1, 0, 0], None, None, True)]),
    ("typo", "Tab. Ecospirin 75 0+1+0 চলবে", [M("Ecosprin", "75 mg", "Tablet", [0, 1, 0], None, None, True)]),
    ("typo", "Tab. Glucomine 500 1+0+1 খাবার পর চলবে", [M("Glucomin", "500 mg", "Tablet", [1, 0, 1], A, None, True)]),
    ("typo", "Syp. Ambrocs 1 চামচ দিনে ৩ বার ৫ দিন", [M("Ambrox", None, "Syrup", [1, 1, 1], None, 5)]),
    ("typo", "Tab. Sergal 40 1+0+1 খাবারের আগে ১ মাস", [M("Sergel", "40 mg", "Tablet", [1, 0, 1], B, 30)]),
    ("typo", "Tab. Rosutine 5mg 0+0+1 ৩ মাস", [M("Rosutin", "5 mg", "Tablet", [0, 0, 1], None, 90)]),
    ("typo", "Tab Clopidd 75 0+1+0 continue", [M("Clopid", "75 mg", "Tablet", [0, 1, 0], None, None, True)]),

    # --- several medicines on a line ---
    ("multi", "Tab. Napa 500 1+1+1 pc 5d; Tab. Fexo 120 0+0+1 10d", [M("Napa", "500 mg", "Tablet", [1, 1, 1], A, 5), M("Fexo", "120 mg", "Tablet", [0, 0, 1], None, 10)]),
    ("multi", "Cap Seclo 20 1+0+1 ac 1 month and Tab Tory 90 1+0+0 pc 5 days", [M("Seclo", "20 mg", "Capsule", [1, 0, 1], B, 30), M("Tory", "90 mg", "Tablet", [1, 0, 0], A, 5)]),
    ("multi", "Amdocal 5 (1+0+0) + Osartil 50 (1+0+0), দুটোই চলবে", [M("Amdocal", "5 mg", None, [1, 0, 0], None, None, True), M("Osartil", "50 mg", None, [1, 0, 0], None, None, True)]),
    ("multi", "Tab Comet 500 1+0+1 pc, Tab Secrin 2 1+0+0 ac — both continue", [M("Comet", "500 mg", "Tablet", [1, 0, 1], A, None, True), M("Secrin", "2 mg", "Tablet", [1, 0, 0], B, None, True)]),
    ("multi", "Tab. Azithrocin 500 1+0+0 ৩ দিন / Tab. Napa 500 1+1+1 ৩ দিন", [M("Azithrocin", "500 mg", "Tablet", [1, 0, 0], None, 3), M("Napa", "500 mg", "Tablet", [1, 1, 1], None, 3)]),
    ("multi", "Tab Atova 20 0+0+1, Tab Ecosprin 75 0+1+0, Tab Bisocor 5 1+0+0 — চলবে", [M("Atova", "20 mg", "Tablet", [0, 0, 1], None, None, True), M("Ecosprin", "75 mg", "Tablet", [0, 1, 0], None, None, True), M("Bisocor", "5 mg", "Tablet", [1, 0, 0], None, None, True)]),
    ("multi", "Syp Ambrox 1 tsf tds + Syp Ace 1.5 tsf qid prn fever, 5 days", [M("Ambrox", None, "Syrup", [1, 1, 1], None, 5), M("Ace", None, "Syrup", [1.5, 1.5, 1.5, 1.5], None, 5, False, True, "fever")]),
    ("multi", "Cap Fluclox 500 1+1+1+1 x 7d, Tab Napa 500 1+1+1 x 3d", [M("Fluclox", "500 mg", "Capsule", [1, 1, 1, 1], None, 7), M("Napa", "500 mg", "Tablet", [1, 1, 1], None, 3)]),
    ("multi", "Tab. Montair 10 0+0+1 and Tab. Fexo 120 0+0+1, ১ মাস", [M("Montair", "10 mg", "Tablet", [0, 0, 1], None, 30), M("Fexo", "120 mg", "Tablet", [0, 0, 1], None, 30)]),
    ("multi", "Tab Filmet 400 1+1+1, Cap Imotil 2 prn, Sachet Orsaline-N প্রতিবার পাতলা পায়খানার পর", [M("Filmet", "400 mg", "Tablet", [1, 1, 1]), M("Imotil", "2 mg", "Capsule", None, None, None, False, True), M("Orsaline-N", None, "Sachet", None, None, None, False, True, "প্রতিবার পাতলা পায়খানার পর")]),
    ("multi", "Tab. Glucomin 500 1+0+1, Tab. Linita 5 1+0+0", [M("Glucomin", "500 mg", "Tablet", [1, 0, 1]), M("Linita", "5 mg", "Tablet", [1, 0, 0])]),
    ("multi", "Cap Doxicap 100 1+0+1 pc 14d & Tab Alben 400 0+0+1 1 day", [M("Doxicap", "100 mg", "Capsule", [1, 0, 1], A, 14), M("Alben", "400 mg", "Tablet", [0, 0, 1], None, 1)]),

    # --- syrups, drops, inhalers, creams, injections ---
    ("liquid", "Syp. Tusca 2 চামচ দিনে ৩ বার খাবারের পর ৫ দিন", [M("Tusca", None, "Syrup", [2, 2, 2], A, 5)]),
    ("liquid", "Syrup Ace — ১.৫ চামচ ৬ ঘণ্টা পর পর জ্বর হলে", [M("Ace", None, "Syrup", [1.5, 1.5, 1.5, 1.5], None, None, False, True, "জ্বর হলে")]),
    ("liquid", "Susp. Flatameal DS 2 tsf tds after meal 2 weeks", [M("Flatameal DS", None, "Suspension", [2, 2, 2], A, 14)]),
    ("liquid", "Syp. Avolac 3 চামচ রাতে — ১ মাস", [M("Avolac", None, "Syrup", [0, 0, 3], None, 30)]),
    ("liquid", "Susp Alben 10 ml once at night", [M("Alben", None, "Suspension", [0, 0, 1], None, 1, False, False, "10 ml")]),
    ("liquid", "Syp Brodil 1 tsf bd x 5 days", [M("Brodil", None, "Syrup", [1, 0, 1], None, 5)]),
    ("liquid", "Ped. drop Napa 1 ml 6 hourly if fever", [M("Napa", None, "Drops", [1, 1, 1, 1], None, None, False, True, "if fever")]),
    ("liquid", "Syp. Pedeamin 1 চামচ রাতে ঘুমানোর আগে ৫ দিন", [M("Pedeamin", None, "Syrup", [0, 0, 1], None, 5)]),
    ("liquid", "Susp. Gaviscon ২ চামচ সকালে ও রাতে খাবারের পর, ২ সপ্তাহ", [M("Gaviscon", None, "Suspension", [2, 0, 2], A, 14)]),
    ("liquid", "Syp. Zinc 1 tsf daily x 10 days", [M("Zinc", None, "Syrup", [1, 0, 0], None, 10)]),
    ("other", "Inh. Ventolin 2 puffs when breathless", [M("Ventolin", None, "Inhaler", None, None, None, False, True, "when breathless")]),
    ("other", "Azmasol inhaler ২ চাপ দিনে ২ বার — চলবে", [M("Azmasol", None, "Inhaler", [2, 0, 2], None, None, True)]),
    ("other", "Inj. Ceftron 1 gm IV 12 hourly × 7 days", [M("Ceftron", "1 gm", "Injection", [1, 0, 1], None, 7, False, False, "IV")]),
    ("other", "Inj Ceftron 2g IV once daily 5 days", [M("Ceftron", "2 gm", "Injection", [1, 0, 0], None, 5, False, False, "IV")]),
    ("other", "Inj. Seclo 40 mg IV stat then 12 hrly", [M("Seclo", "40 mg", "Injection", [1, 0, 1], None, None, False, False, "IV, stat then 12 hourly")]),
    ("other", "Inj. Hepa-B 1 ml IM — 0, 1, 6 months", [M("Hepa-B", None, "Injection", None, None, None, False, False, "IM, 0, 1, 6 months")]),
    ("other", "Cream Dermasol — আক্রান্ত স্থানে দিনে ২ বার লাগাবেন, ২ সপ্তাহ", [M("Dermasol", None, "Cream", [1, 0, 1], None, 14)]),
    ("other", "Oint. Bactroban apply thrice daily x 7 days", [M("Bactroban", None, "Ointment", [1, 1, 1], None, 7)]),
    ("other", "Clotrim cream রাতে লাগাবেন ১৪ দিন", [M("Clotrim", None, "Cream", [0, 0, 1], None, 14)]),
    ("other", "Gel Diclofen ব্যথার জায়গায় দিনে ৩ বার মালিশ", [M("Diclofen", None, "Gel", [1, 1, 1])]),
    ("other", "E/D Optimox 1 drop 6 hourly both eyes x 7d", [M("Optimox", None, "Drops", [1, 1, 1, 1], None, 7, False, False, "both eyes")]),
    ("other", "Eye drop Ciprocin ২ ফোঁটা দিনে ৪ বার ৫ দিন", [M("Ciprocin", None, "Drops", [2, 2, 2, 2], None, 5)]),
    ("other", "Supp. Napa 125 mg rectally if fever > 102", [M("Napa", "125 mg", "Suppository", None, None, None, False, True, "rectally if fever > 102")]),
    ("other", "Sachet Orsaline-N প্রতিবার পায়খানার পর ১টা আধা লিটার পানিতে", [M("Orsaline-N", None, "Sachet", None, None, None, False, True, "প্রতিবার পায়খানার পর, আধা লিটার পানিতে")]),
    ("other", "Savlon লাগাবেন দিনে ২ বার ক্ষতস্থানে", [M("Savlon", None, None, [1, 0, 1])]),

    # --- as needed ---
    ("prn", "Tab Napa 500 প্রয়োজনে ১টা", [M("Napa", "500 mg", "Tablet", None, None, None, False, True)]),
    ("prn", "Tab. Napa Extra ১টা মাথাব্যথা হলে, দিনে ৩টার বেশি নয়", [M("Napa Extra", None, "Tablet", None, None, None, False, True, "মাথাব্যথা হলে, দিনে ৩টার বেশি নয়")]),
    ("prn", "Tab Emistat 4 mg বমি বমি লাগলে ১টা", [M("Emistat", "4 mg", "Tablet", None, None, None, False, True, "বমি বমি লাগলে")]),
    ("prn", "Tab. Clofenac 50 ব্যথা হলে ১+০+১ খাবারের পর", [M("Clofenac", "50 mg", "Tablet", [1, 0, 1], A, None, False, True, "ব্যথা হলে")]),
    ("prn", "Tab. Nitrocontin 2.6 SOS chest pain", [M("Nitrocontin", "2.6 mg", "Tablet", None, None, None, False, True, "chest pain")]),
    ("prn", "Tab. Sedil 5 ঘুম না হলে রাতে ১টা", [M("Sedil", "5 mg", "Tablet", [0, 0, 1], None, None, False, True, "ঘুম না হলে")]),
    ("prn", "Supp. Ace 250 জ্বর ১০২° এর উপরে গেলে", [M("Ace", "250 mg", "Suppository", None, None, None, False, True, "জ্বর ১০২° এর উপরে গেলে")]),
    ("prn", "Tab Motigut 10 if nausea, before meal", [M("Motigut", "10 mg", "Tablet", None, B, None, False, True, "if nausea")]),

    # --- Bangla-script brand names (hard: the list is in English letters) ---
    ("bn_script", "নাপা ৫০০ ১+১+১ খাবারের পর ৫ দিন", [M("Napa", "500 mg", None, [1, 1, 1], A, 5)]),
    ("bn_script", "সেকলো ২০ ১+০+১ খাবারের আগে ১ মাস", [M("Seclo", "20 mg", None, [1, 0, 1], B, 30)]),
    ("bn_script", "ফেক্সো ১২০ রাতে ১টা ১০ দিন", [M("Fexo", "120 mg", None, [0, 0, 1], None, 10)]),
    ("bn_script", "মোনাস ১০ রাতে ১টা চলবে", [M("Monas", "10 mg", None, [0, 0, 1], None, None, True)]),
    ("bn_script", "এইস সিরাপ ১ চামচ দিনে ৩ বার জ্বর হলে", [M("Ace", None, "Syrup", [1, 1, 1], None, None, False, True, "জ্বর হলে")]),
    ("bn_script", "এমডোকাল ৫ সকালে ১টা চলবে", [M("Amdocal", "5 mg", None, [1, 0, 0], None, None, True)]),
    ("bn_script", "অ্যালাট্রল ১০ রাতে ১টা ৭ দিন", [M("Alatrol", "10 mg", None, [0, 0, 1], None, 7)]),
    ("bn_script", "মন্টেয়ার ১০ ০+০+১ এক মাস", [M("Montair", "10 mg", None, [0, 0, 1], None, 30)]),
    ("bn_script", "টোরি ৯০ সকালে নাস্তার পরে ৫ দিন", [M("Tory", "90 mg", None, [1, 0, 0], A, 5)]),
    ("bn_script", "সার্জেল ২০ ১+০+১ খাবারের ৩০ মিনিট আগে ১৪ দিন", [M("Sergel", "20 mg", None, [1, 0, 1], B, 14)]),

    # --- harder / edge cases ---
    ("hard", "Tab. Cortan 5 mg 2+2+2 × 5 days, then 1+1+1 × 5 days, then stop", [M("Cortan", "5 mg", "Tablet", [2, 2, 2], None, 5, False, False, "then 1+1+1 × 5 days, then stop")]),
    ("hard", "Tab. Napa 500 2 tabs stat, then 1 tds", [M("Napa", "500 mg", "Tablet", [1, 1, 1], None, None, False, False, "2 tabs stat")]),
    ("hard", "Tab Folison 5 mg alternate day — 3 months", [M("Folison", "5 mg", "Tablet", [1, 0, 0], None, 90, False, False, "alternate day")]),
    ("hard", "Tab. Vigorex 50 mg — সহবাসের ১ ঘণ্টা আগে, প্রয়োজনে", [M("Vigorex", "50 mg", "Tablet", None, None, None, False, True, "সহবাসের ১ ঘণ্টা আগে")]),
    ("hard", "Tab Thyrox 50 — weekdays 1, Friday ½", [M("Thyrox", "50 mcg", "Tablet", [1, 0, 0], None, None, False, False, "weekdays 1, Friday ½")]),
    ("hard", "Tab. Bizoran 5/20 1+0+0 চলবে", [M("Bizoran", "5 mg + 20 mg", "Tablet", [1, 0, 0], None, None, True)]),
    ("hard", "Tab Napa Extra 1+1+1 pc 3 days (not Napa)", [M("Napa Extra", None, "Tablet", [1, 1, 1], A, 3, False, False, "not Napa")]),
    ("hard", "Tab. Ace Plus ১+০+১ খাবারের পর ৩ দিন", [M("Ace Plus", None, "Tablet", [1, 0, 1], A, 3)]),
    ("hard", "Tab. Napa Rapid 500 প্রয়োজনে দিনে সর্বোচ্চ ৪টা", [M("Napa Rapid", "500 mg", "Tablet", None, None, None, False, True, "দিনে সর্বোচ্চ ৪টা")]),
    ("hard", "Tab. Normens 5 mg 1+0+1 from day 19 of cycle for 10 days", [M("Normens", "5 mg", "Tablet", [1, 0, 1], None, 10, False, False, "from day 19 of cycle")]),
    ("hard", "Tab Atova 10 + Tab Atova 10 (মোট ২টা) রাতে", [M("Atova", "10 mg", "Tablet", [0, 0, 2], None, None, False, False, "মোট ২টা")]),
    ("hard", "Cap. Exium 20mg 1+0+1, then 1+0+0 after 2 weeks — total 2 months", [M("Exium", "20 mg", "Capsule", [1, 0, 1], None, 60, False, False, "then 1+0+0 after 2 weeks")]),
]

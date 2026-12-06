# HealthNexus BD — Version 2 Plan

> **অবস্থা:** Phase ১ আর ২ শেষ আর commit হয়েছে (`v2` branch: `c8dd52a`, `d1ab390`)। Phase ৩, ৪ আর ৫ বাকি। কিছুই push, merge বা live হয়নি।
> **কী আছে:** রোগীর registration সহজ করা, জরুরি অবস্থায় access (nominee আর break-glass), নিজের train করা AI model (HealthNexus-Med) আর ওষুধের RAG, doctor-এর "Ask the chart", রোগীর Android app।
> **কী নেই (পরে হবে):** family account, offline emergency card, বাংলায় কথা বলা assistant।

---

## ০. যে নিয়মগুলো সব phase-এ মানা হবে

1. **Live system ছোঁয়া হবে না।** সব কাজ `v2` branch-এ। জমা দেওয়া report-এর সাথে live system মিলতে হবে। তাই defense-এর আগে তুমি ঠিক না করলে merge হবে না।
2. **রোগীর অনুমতিই মূল নীতি।** জরুরি অবস্থার পথও খোলা থাকবে নজরদারির মধ্যে। কোনো access গোপন থাকবে না।
3. **প্রতিটা phase-এর পরে একই যাচাই:** test (backend আর frontend), type-check, build, browser-এ হাতে চালিয়ে দেখা, তারপর code review।
4. **বানানো তথ্য নয়।** Demo data আলাদা থাকবে, আসল মানুষের তথ্য ব্যবহার হবে না।
5. **প্রতিটা নতুন action audit log-এ যাবে।** Log আগের মতোই append-only থাকবে।

---

## ১. কাজের ক্রম, আর কেন এই ক্রম

| Phase | কাজ | আন্দাজ সময় | কেন এই ক্রমে |
|---|---|---|---|
| **১** | Registration: ফোন OTP দিয়ে যাচাই, NID আর email optional | ৩–৪ দিন | পরের দুই phase-এ রোগীর ফোনই ভিত্তি। আগে ফোনটা যাচাই না হলে nominee আর push দুটোই ভুল মানুষের কাছে যেতে পারে। |
| **২** | জরুরি access: nominee + break-glass + admin যাচাই | ৪–৫ দিন | Doctor-এর দিকের কাজ, ওয়েবসাইটেই দেখানো যায়। Report-এর limitation (6.3-এর ৫ নম্বর) সরাসরি সমাধান করে। |
| **৩** | নিজের AI model (HealthNexus-Med) + ওষুধের RAG | ~২ সপ্তাহ | Project-এর সবচেয়ে বড় "নিজের কাজ"। সময় সবচেয়ে বেশি লাগবে আর ফল অনিশ্চিত, তাই আগে শুরু। |
| **৪** | Doctor-এর "Ask the chart" (রোগীর record-এর উপর RAG) | ৪–৬ দিন | Phase ৩-এর খোঁজার ব্যবস্থা আবার কাজে লাগবে, তাই দ্রুত হবে। |
| **৫** | রোগীর Android app | ৫–৭ দিন | ওয়েবসাইটকে মোড়ানো, তাই আগের সব feature app-এ নিজে থেকেই আসবে। |
| — | পরে: family, emergency card, voice | — | এখন বাদ |

**বাকি কাজের আন্দাজ: ৩.৫–৪ সপ্তাহ।** প্রতিটা phase নিজেই সম্পূর্ণ: শেষ হলে test, commit আর defense-এ দেখানো যায়। মাঝপথে সময় ফুরালেও আধা-শেষ কিছু থাকবে না। Defense-এর তারিখ হঠাৎ কাছে এলে Phase ৫ (app) আগে টানা যাবে, কারণ ওটা সবচেয়ে কম ঝুঁকির কাজ।

**AI-তে কোন কাজ কে করবে:**

| কাজ | কে করবে |
|---|---|
| Prescription-এর লাইন পড়ে ঘর পূরণ (নতুন) | **নিজের model**, সাথে ওষুধের RAG। ব্যর্থ হলে Gemini, তারপর নিয়মভিত্তিক। |
| রোগীর record নিয়ে প্রশ্ন, "Ask the chart" (নতুন) | **নিজের retrieval**, উত্তর লেখে Gemini, উৎসসহ। |
| Chat assistant, visit summary, history overview | Gemini (আগের মতো, কিছু বদলাবে না) |

---

## ২. Phase ১ — Registration সহজ করা

### লক্ষ্য
Email বা NID না থাকলেও যে কেউ শুধু ফোন নম্বর দিয়ে account খুলতে পারবে। আর ফোন নম্বরটা যে সত্যিই তার, সেটা যাচাই হবে।

### কেন দরকার
- এখন registration-এ email আর NID **বাধ্যতামূলক**। অনেক রোগীর email নেই, আর NID সাথে থাকে না।
- এখন ফোন নম্বর **যাচাই হয় না**। কেউ ভুল নম্বর দিলে তার record খোলার consent OTP অচেনা মানুষের কাছে চলে যাবে।
- NID এখন শুধু ডুপ্লিকেট আটকায়, সরকারি database-এর সাথে যাচাই হয় না, আর database-এ plain text-এ রাখা থাকে।

### নিয়ম
| বিষয় | এখন | নতুন |
|---|---|---|
| ফোন নম্বর | বাধ্যতামূলক, যাচাই নেই | বাধ্যতামূলক, **SMS OTP দিয়ে যাচাই** |
| Email | বাধ্যতামূলক | **Optional** |
| NID / জন্মনিবন্ধন | বাধ্যতামূলক, plain text | **Optional**, পরে profile থেকে যোগ করা যাবে। **Encrypted** থাকবে, ডুপ্লিকেট ধরতে আলাদা keyed hash। |
| Login | email বা ফোন | আগের মতো, email না থাকলে শুধু ফোন |
| Password ভুলে গেলে | email বা SMS | আগের মতো, email না থাকলে SMS |

### Database
- `users.email` → nullable, তবে unique থাকবে
- `patients.nid` → nullable, encrypted। নতুন column `nid_hash` (unique, nullable)।
- নতুন table `phone_verifications`: ফোন, OTP-এর hash, মেয়াদ, কতবার চেষ্টা, কখন ব্যবহার হয়েছে। এখনকার `password_reset_tokens`-এর মতো।
- **পুরনো data-র migration:** এখনকার NID-গুলো encrypt করা আর hash বানানো। এখনকার রোগীদের ফোন "যাচাই হয়নি" হিসেবে চিহ্নিত থাকবে, পরের login-এ যাচাই চাওয়া হবে।

### API
| Method | Path | কাজ |
|---|---|---|
| POST | `/auth/register/phone` | ফোনে OTP পাঠায় (প্রতি নম্বরে ৬০ সেকেন্ডে ১টা, ঘণ্টায় ৫টা) |
| POST | `/auth/register` | এখনকার endpoint। এখন যাচাই করা ফোনের প্রমাণ (একবার ব্যবহারযোগ্য token) লাগবে, email আর NID optional। |
| POST | `/patient/profile/nid` | পরে NID যোগ করা |

### Frontend
- Registration form: প্রথমে ফোন → OTP → বাকি তথ্য। Email আর NID-এর পাশে "(ঐচ্ছিক)" লেখা।
- Profile: NID না থাকলে "যোগ করুন" বাটন।

### সতর্কতা
- **SMS-এর দৈনিক সীমা এখন ৫০টা** (`SMS_DAILY_LIMIT`, `backend/src/services/sms.ts`)। Registration, consent, nominee আর emergency সবাই এই এক সীমা ভাগ করবে। সীমা বাড়াতে হবে, আর BulkSMSBD-তে balance রাখতে হবে।
- **ডুপ্লিকেট account:** NID ছাড়া একজন মানুষ দুই নম্বরে দুই UHID খুলতে পারবে। আপাতত মেনে নিচ্ছি। পরে admin-এর জন্য "account মেলানো" tool রাখা যায়।

### Test
ফোন OTP: ঠিক, ভুল, মেয়াদ শেষ, বারবার চাওয়া, একসাথে অনেক চেষ্টা। Email আর NID ছাড়া registration। একই NID দুবার (hash দিয়ে ধরা)। Database-এ NID plain text-এ নেই। পুরনো account-এর migration।

### শেষ হলো কখন
- শুধু ফোন দিয়ে account খোলা যায়, আর ভুল নম্বরে account খোলা যায় না
- সব পুরনো test আর নতুন test pass
- Database-এ কোনো NID plain text-এ নেই

### যা হয়েছে (২০২৬-১২-০৪)
- Backend: `phone_verifications` table, `users.phone_verified_at`, `patients.nid_hash`; migration `20261205120000_phone_verification_optional_email_nid`। নতুন endpoint: `/auth/register/phone`, `/auth/register/phone/verify`, `/auth/phone/code`, `/auth/phone/verify`, `/patient/profile/nid`।
- পুরনো NID server চালু হওয়ার সময় নিজে থেকে encrypt হয় (`encryptLegacyNids`)। v1-এর data দিয়ে আলাদা database-এ পরীক্ষা করা হয়েছে।
- পুরনো রোগীর ফোন "যাচাই হয়নি" থাকে; dashboard-এ ব্যানার আসে, login আটকায় না।
- Production-এ registration-এর কোড কখনো স্ক্রিনে দেখায় না (শুধু আসল SMS)। Code পাঠানোর endpoint-এ IP-প্রতি আলাদা সীমা (১৫ মিনিটে ১০টা)।
- Frontend: রোগীর registration তিন ধাপে (ফোন → কোড → তথ্য), profile-এ NID যোগ করা, ফোনের "যাচাইকৃত" চিহ্ন, admin audit-এ email না থাকলে ফোন।
- Test: backend ৪৪৯টা (আগে ৪০৮), frontend ৩৫৯টা, সব pass। Coverage lines ৯৬.৭২%, branches ৮৩.৫৩%।
- Doctor আর lab-এর registration আগের মতোই (email বাধ্যতামূলক, ফোন যাচাই নেই)।

---

## ৩. Phase ২ — জরুরি access (Nominee + Break-glass)

### লক্ষ্য
রোগী অচেতন বা OTP দেওয়ার অবস্থায় না থাকলেও doctor চিকিৎসার জন্য দরকারি তথ্য পাবেন। কিন্তু কোনো access গোপন থাকবে না, অপব্যবহার ধরা পড়বে।

### পুরো flow
```
রোগী অচেতন → Doctor রোগী খোঁজেন → "Emergency" বাটন → কারণ লেখেন (বাধ্যতামূলক)
        │
        ├─ ক) অপেক্ষা করা যায় → OTP যায় যাচাই করা nominee-দের ফোনে
        │                       → nominee doctor-কে বলেন → সাধারণ ৩০ মিনিটের session
        │
        └─ খ) অপেক্ষার সময় নেই / nominee-কে পাওয়া যায়নি → Break-glass
                                → সাথে সাথে ৩০ মিনিটের session, শুধু পড়া যাবে

দুই ক্ষেত্রেই: রোগী আর nominee SMS পান, audit log-এ "Emergency" চিহ্ন থাকে।
Break-glass-এর ক্ষেত্রে admin যাচাই করেন।
```

### ক) Nominee-র নিয়ম
- রোগী সর্বোচ্চ **২ জন** nominee রাখবেন: নাম, সম্পর্ক, ফোন।
- Nominee যোগ করলে **তাঁর ফোনে OTP যাবে**। নিশ্চিত না করা পর্যন্ত তিনি nominee হবেন না, যাতে কেউ অন্যের নম্বর বসাতে না পারে।
- Nominee শুধু OTP বলতে পারবেন। **তাঁর কোনো account নেই, তিনি নিজে record দেখতে পারবেন না।**
- রোগী যেকোনো সময় nominee বদলাতে বা সরাতে পারবেন। প্রতিটা বদল audit-এ যাবে।
- Emergency OTP **সব যাচাই করা nominee-র কাছে একসাথে** যাবে। যিনি আগে পান তিনি বলবেন।

### খ) Break-glass-এর নিয়ম
- শুধু **verified doctor**, আর **কারণ লেখা বাধ্যতামূলক**। কারণ সর্বনিম্ন ২০ অক্ষর, "emergency" লিখে পার পাওয়া যাবে না।
- **৩০ মিনিট, শুধু পড়া।** নতুন visit বা prescription লেখা যাবে না।
  - সিদ্ধান্ত (২০২৬-১২-০৪): শুধু পড়া। লিখতে হলে doctor অনুমতি চাইবেন (break-glass চলাকালীনও চাওয়া যায়)।
- **কোনো সময় বাধা দেওয়া হবে না।** সংখ্যার সীমা পার হলে শুধু নজরদারি বাড়বে:

| একদিনে কতবার | কী হবে |
|---|---|
| সাধারণ doctor: ১–২ বার / Emergency department: ১–১০ বার | সাধারণ break-glass। Admin ২৪ ঘণ্টার মধ্যে যাচাই করবেন। |
| এর বেশি | Access **তবু পাবেন**, কিন্তু: কারণ আরও বিস্তারিত লিখতে হবে, admin-এর কাছে **সাথে সাথে alert** যাবে, আর doctor-এর screen-এ সতর্কবার্তা দেখাবে। |

- Admin কোনো doctor-কে **"Emergency department"** চিহ্ন দিতে পারবেন। তাঁর সাধারণ সীমা বেশি থাকবে।

### রোগী কী দেখবেন
- **সাথে সাথে SMS আর in-app notification:** "Dr. X জরুরি অবস্থায় আপনার record খুলেছেন। কারণ: …"। Nominee-রাও SMS পাবেন।
- "কে আমার data দেখেছে" পাতায় emergency access **লাল চিহ্নসহ** দেখাবে, পাশে **"এটা ভুল ছিল"** বাটন।

### Admin কী দেখবেন
নতুন পাতা **"Emergency যাচাই"**। প্রতিটা break-glass-এর জন্য:
- Doctor, রোগী, কারণ, সময়, আর রোগী "ভুল" রিপোর্ট করেছেন কিনা
- **সন্দেহজনক ধরন আলাদা দেখাবে:**
  - একই রোগীকে বারবার খোলা
  - Emergency access-এর পরে কোনো visit বা prescription লেখা হয়নি (শুধু দেখেছেন, চিকিৎসা করেননি)
  - রাতে অনেকগুলো
  - দৈনিক সীমা পার
- দুটো বাটন: **"ঠিক ছিল"** আর **"অপব্যবহার"**। অপব্যবহার চাপলে doctor suspend হবেন, আর কারণ লিখতে হবে।

### Database
- নতুন table `nominees`: রোগী, নাম, সম্পর্ক, ফোন, `verified_at`, `created_at`
- `access_sessions`-এ নতুন column:
  - `kind`: `consent` / `nominee` / `emergency`
  - `reason`
  - `reviewed_at`, `reviewed_by`, `review_outcome` (`ok` / `misuse`)
  - `patient_flagged_at`
- `otp_tokens`-এ `sent_to`: `patient` / `nominee`
- `doctors`-এ `is_emergency_dept` (boolean)
- Enum:
  - `AuditAction`-এ `emergency`
  - `NotificationType`-এ `emergency_access`
- **খেয়াল রাখতে হবে:** এখনকার notification শুধু রোগীর জন্য। Admin-এর alert আপাতত admin dashboard-এ সংখ্যা আর লাল চিহ্ন দিয়ে দেখানো হবে। Admin-কে email পাঠানো পরে।

### API
| Method | Path | কে | কাজ |
|---|---|---|---|
| GET / POST / DELETE | `/patient/nominees` | রোগী | তালিকা / যোগ (OTP পাঠায়) / সরানো |
| POST | `/patient/nominees/:id/verify` | রোগী | nominee-র OTP দিয়ে নিশ্চিত করা |
| POST | `/consent/emergency/nominee` | doctor | কারণসহ nominee-দের OTP পাঠানো |
| POST | `/consent/emergency/break-glass` | doctor | কারণসহ সাথে সাথে session |
| POST | `/patient/audit/:id/flag` | রোগী | "এটা ভুল ছিল" |
| GET | `/admin/emergency` | admin | যাচাইয়ের তালিকা আর সন্দেহজনক চিহ্ন |
| POST | `/admin/emergency/:id/review` | admin | "ঠিক ছিল" / "অপব্যবহার" |
| POST | `/admin/doctors/:id/emergency-dept` | admin | Emergency department চিহ্ন দেওয়া বা সরানো |

**Code কোথায় বদলাবে:**
- `consent` module (`backend/src/modules/consent/`)
- record লেখার আগে session-এর ধরন দেখা (`doctor` module)
- `patient`, `admin`, `notifications`
- Frontend: doctor-এর "Find patient", রোগীর profile আর access log, admin-এর নতুন পাতা

### Test
- Nominee: যোগ, যাচাই, যাচাই ছাড়া কাজ না করা, সর্বোচ্চ ২ জন, সরানো
- Nominee দিয়ে emergency session খোলা
- Break-glass:
  - কারণ ছাড়া কাজ হয় না
  - শুধু পড়া যায়, record লেখা যায় না
  - ৩০ মিনিটে শেষ হয়
  - সীমা পার হলেও বাধা না, কিন্তু alert যায়
- রোগী আর nominee-র SMS ও notification যায়
- Audit-এ `emergency` লেখা হয়, পরে কেউ মুছতে পারে না
- Admin: যাচাই, অপব্যবহার হলে suspend
- "ভুল ছিল" রিপোর্ট
- অন্য রোগী বা অন্য doctor-এর access ভাঙা যায় না

### শেষ হলো কখন
- রোগী অচেতন থাকলেও doctor দুই পথেই তথ্য পান
- প্রতিটা emergency access রোগী জানেন, আর admin-এর তালিকায় ওঠে
- সব test pass

### যা হয়েছে (২০২৬-১২-০৪)
- Migration `20261206120000_emergency_access`: `nominees` table, `access_sessions.kind/reason/over_limit/patient_flagged_at/review_*`, `otp_tokens.sent_to`, `doctors.is_emergency_dept`, enum `emergency` আর `emergency_access`।
- Plan-এর সব API। Break-glass session আর তার audit entry এক transaction-এ, doctor-প্রতি lock নিয়ে (সীমা একসাথে আসা অনুরোধেও ঠিক থাকে)।
- Nominee-কোডের সীমা: doctor-প্রতি ঘণ্টায় ১০টা, একই রোগীর জন্য ঘণ্টায় ৩টা (গণহারে SMS বা কোড আন্দাজ ঠেকাতে)। Break-glass-এ কোনো সীমা নেই।
- Break-glass চলাকালীন doctor অনুমতি চাইতে পারেন; অনুমতি পেলে emergency session শেষ হয়ে সাধারণ session চলে।
- Admin "Emergency review" পাতা: সন্দেহের চিহ্ন (সীমা পার, রোগীর রিপোর্ট, ৩০ দিনে একই রোগী, এক দিনে কোনো ভিজিট নেই, রাতে বারবার)। অপব্যবহারে doctor suspend আর তাঁর সব খোলা session বন্ধ।
- Frontend: doctor-এর Emergency panel আর read-only chart, রোগীর nominee card, access log-এ লাল চিহ্ন আর "এটা ঠিক হয়নি", consent পাতার badge, admin-এর যাচাই পাতা, dashboard সতর্কবার্তা, menu-তে সংখ্যা, emergency department switch।
- Test: backend ৫২৩টা, frontend ৩৭৭টা, সব pass। Coverage lines ৯৬.৯১%, branches ৮৪.৫৪%।


---

## ৪. Phase ৩ — নিজের AI model (HealthNexus-Med) + ওষুধের RAG

### লক্ষ্য
Doctor এক লাইনে prescription লিখবেন, যেভাবে আসলে লেখেন:

> Napa 500 1+1+1 খাবার পরে ৫ দিন, Seclo 20 1+0+0 খাবার আগে

**নিজের train করা model** লাইনটা পড়ে prescription-এর ঘরগুলো পূরণ করবে:
- brand নাম আর তার generic নাম (Napa → Paracetamol);
- শক্তি (500mg);
- সকাল-দুপুর-রাতের মাত্রা (১-১-১);
- খাবারের আগে না পরে;
- কত দিন।

এরপর **ওষুধের RAG** model-এর উত্তর সরকারি ওষুধের তালিকার সাথে মিলিয়ে যাচাই করবে। Doctor দেখে, দরকার হলে ঠিক করে save করবেন। রোগী তাঁর পাতায় বাংলায় সময়সূচি দেখবেন: "সকালে ১টা, দুপুরে ১টা, রাতে ১টা, খাবারের পরে"।

### কেন দরকার
- **নিজের কাজ:** শুধু Gemini-র API ডাকলে বলা হবে "অন্যের AI জুড়ে দিয়েছ"। এখানে dataset, training, মূল্যায়ন আর চালানো, সবই নিজের।
- **স্থানীয় সমস্যা:** "1+0+1" লেখার ধরন, দেশি brand নাম, বাংলা-ইংরেজি মেশানো লেখা। বড় সাধারণ model-ও এখানে প্রায়ই ভুল করে।
- **Privacy:** Model চলবে নিজের server-এ। Prescription-এর লেখা Google-এ যাবে না, শুধু fallback-এর সময় ছাড়া।
- **পরের phase-এর ভিত্তি:** Phase ৫-এর app ওষুধের সময়সূচি দেখাতে আর reminder দিতে এই structured data ব্যবহার করবে।

### কী করবে না
Model **শুধু এই একটা কাজ** করবে। সাধারণ প্রশ্নের উত্তর দেবে না, chat করবে না, চিকিৎসা-পরামর্শও দেবে না। ছোট model-কে সব কাজ দিলে সে বানানো উত্তর দেয়, আর medical system-এ সেটা বিপজ্জনক। Chat, summary আর overview আগের মতো Gemini-তেই চলবে।

### Data: কোথা থেকে
DIMS ব্যবহার করা হবে না। এটা বেসরকারি, মালিকানাধীন database (ITmedicus/TWgBD), কোনো খোলা download বা API নেই। DIMS শুধু test set-এর উত্তর হাতে মেলানোর কাজে লাগবে।

| উৎস | কী পাব | ব্যবহার |
|---|---|---|
| DGDA-র নিবন্ধিত ওষুধের সরকারি তালিকা (DGHS-এর Bangladesh Core FHIR guide) | Brand, generic, শক্তি, ধরন | **মূল ওষুধের তালিকা।** সবচেয়ে কর্তৃত্বপূর্ণ উৎস। |
| Mendeley: "Medicinal Products in Bangladesh" (২০২৪, DOI 10.17632/zhtvkny53n.1) | Brand, generic, শক্তি, প্রস্তুতকারক | তালিকা পূরণ আর মিলিয়ে দেখা। Report-এ সরাসরি reference দেওয়া যাবে। |
| Mendeley: Bangla-MedER | বাংলা medical লেখায় চিহ্নিত ওষুধ আর উপসর্গ | বাংলা অংশের training আর test |
| Medex থেকে scrape করা Kaggle dataset | ~২১ হাজার ওষুধ | **শুধু সহায়ক হিসেবে**, উপরের উৎসে ফাঁক থাকলে। License পরিষ্কার না। |

প্রতিটা উৎসের license আর তারিখ লিখে রাখা হবে (`ml/data/SOURCES.md`)। শুরুতেই প্রতিটার license যাচাই হবে। কোনোটা ব্যবহারযোগ্য না হলে বাদ যাবে।

### Dataset
- **Train (~৮০০–১০০০ লাইন):** ওষুধের তালিকা আর বাস্তব লেখার ধরন মিলিয়ে বানানো হবে:
  - মাত্রা লেখার ধরন: `1+0+1`, `১+০+১`, `BD`, `TDS`, `HS`;
  - মেয়াদ: `x 7d`, `৭ দিন`, `চলবে`;
  - খাবারের সময়: `খাবার আগে/পরে`, `ভরা পেটে`;
  - বানান ভুল, বড়-ছোট হাতের অক্ষর মেশানো।

  বৈচিত্র্য বাড়াতে Gemini দিয়ে কিছু লাইন নতুন করে লেখানো হতে পারে। Report-এ এটা "data augmentation" হিসেবে লেখা থাকবে।
- **Test (~১৫০ লাইন), সবচেয়ে গুরুত্বপূর্ণ:**
  - হাতে লেখা হবে, train-এর template থেকে আলাদা ধরনে, যাতে model template মুখস্থ করে পাস না করে।
  - প্রতিটা উত্তর হাতে যাচাই হবে, সম্ভব হলে একজন doctor দেখে দেবেন।
  - **Test set-এর কোনো লাইন training-এ যাবে না।**
- **উত্তরের ধরন (JSON):** প্রতিটা ওষুধের জন্য `brand`, `generic`, `strength`, `form`, `dose {morning, noon, night}`, `timing` (before/after food), `durationDays`, `notes`।

### Model আর training
- **Base model:** ১–২ বিলিয়ন parameter-এর খোলা model। প্রথম পছন্দ Qwen পরিবার, কারণ এর license Apache-2.0, অনুমতি নেওয়ার ঝামেলা নেই। শুরুতে ২–৩টা model-এ ছোট একটা base test চালিয়ে চূড়ান্ত করা হবে। Gemma আর Llama-তে license মেনে নেওয়ার ধাপ আছে।
- **পদ্ধতি:** QLoRA fine-tuning, Kaggle-এর free GPU-তে। নিজের PC-তে NVIDIA GPU নেই।
- **Retrieval-augmented model:** Training আর ব্যবহার দুই সময়েই prompt-এ ওষুধের তালিকা থেকে খুঁজে আনা কয়েকটা সম্ভাব্য ওষুধ (নাম আর generic) দেওয়া থাকবে।
  - এতে model-কে ২০ হাজার brand মুখস্থ করতে হয় না, তালিকা থেকে বেছে নেয়।
  - বানানো generic নামের ঝুঁকি কমে।
  - নতুন ওষুধ এলে শুধু তালিকা বদলালেই চলে, model আবার train করতে হয় না।
- **ফলাফল:** Model Hugging Face Hub-এ রাখা হবে, আর ছোট করে (GGUF, 4-bit) CPU-তে চালানোর উপযোগী করা হবে।

### চালানো (serving)
- **Model server:** Hugging Face Space (free CPU)। Model চলবে llama.cpp দিয়ে। *(পরে Modal-এ সরানো হয়েছে; নিচে "যা হয়েছে" দেখুন।)*
  - **উত্তরের গঠন বাঁধা থাকবে:** JSON grammar দিয়ে উত্তর সবসময় নির্দিষ্ট গঠনের JSON হবে।
  - **গোপন key:** একটা গোপন key (`MODEL_API_KEY`) ছাড়া কেউ ডাকতে পারবে না।
- **Backend:** নতুন `backend/src/services/rxParser.ts`, চার ধাপে কাজ করবে:
  1. নিজের model-কে ডাকবে, সময়সীমা ~৮ সেকেন্ড।
  2. উত্তর zod দিয়ে যাচাই করবে।
  3. প্রতিটা ওষুধ ওষুধের তালিকায় মেলাবে (RAG)।
  4. যেকোনো ধাপে ব্যর্থ হলে Gemini, তারপর নিয়মভিত্তিক parser।

  উত্তরে লেখা থাকবে কে উত্তর দিয়েছে (`source`), আর প্রতিটা ওষুধ তালিকায় পাওয়া গেছে কি না।
- **নতুন API:** `POST /doctor/prescriptions/parse`, শুধু doctor-এর জন্য, rate limit সহ। এই API কিছু save করে না, শুধু ঘর পূরণের প্রস্তাব দেয়। Save হবে আগের prescription API দিয়েই।

### ওষুধের তালিকা (database)
- **নতুন table `drugs`:** brand, generic, শক্তি, ধরন, প্রস্তুতকারক, উৎস।
- **খোঁজা:** Postgres-এর `pg_trgm` দিয়ে কাছাকাছি বানান মিলিয়ে খোঁজা। "Napa", "napa500", "নাপা", সবই খুঁজে পাবে।
- **Import script:** উৎস থেকে তালিকা পরিষ্কার করে database-এ ঢোকাবে, বারবার চালালেও কোনো ওষুধ দুবার ঢুকবে না।

### Frontend
- **Doctor:** prescription ফর্মে "দ্রুত লেখা" বাক্স। লাইন লিখে "পূরণ করো" চাপলে ঘরগুলো ভরে যাবে।
  - প্রতিটা ওষুধের পাশে চিহ্ন থাকবে: "তালিকায় যাচাই হয়েছে" ✓, অথবা "তালিকায় পাওয়া যায়নি, দেখে নিন" ⚠।
  - কে পূরণ করেছে, সেটাও দেখাবে: HealthNexus-Med, Gemini, নাকি নিয়ম।
- **রোগী:** prescription-এর পাশে বাংলায় সময়সূচি। এটা save করা ঘর থেকে সরাসরি তৈরি হবে, AI লাগবে না।

### মূল্যায়ন (report-এর জন্য)
একই test set-এ পাঁচটা পদ্ধতির তুলনা: নিয়মভিত্তিক, base model (fine-tune ছাড়া), নিজের model, নিজের model + RAG, আর Gemini।

| মাপকাঠি | কী মাপে |
|---|---|
| Field accuracy / F1 | প্রতিটা ঘর (generic, শক্তি, মাত্রা, সময়, মেয়াদ) কত শতাংশ ঠিক |
| পুরো ওষুধ ঠিক | একটা ওষুধের সব ঘর একসাথে ঠিক হলো কত শতাংশে |
| JSON সঠিক | কত শতাংশ উত্তর সঠিক গঠনের |
| গতি | প্রতি লাইনে কত সময় |
| খরচ আর privacy | প্রতি অনুরোধে খরচ, data বাইরে যায় কি না |

ফলাফল যাবে `docs/ML-RESULTS.md`-এ, টেবিল আর চার্টসহ। **ফল যা আসবে, সৎভাবে সেটাই লেখা হবে।**

### Live-এ বসানোর শর্ত
নিজের model live system-এ প্রথম পছন্দ হবে **শুধু তখনই**, যখন দুটো শর্ত মিলবে:
- test set-এ সঠিক JSON অন্তত ৯৯%;
- field accuracy Gemini-র চেয়ে ৩ পয়েন্টের বেশি কম না।

না মিললে Gemini প্রথম পছন্দ থাকবে, আর নিজের model থাকবে report-এর গবেষণা-ফল হিসেবে। Report-এ সেটাও বৈধ ফল।

### Repo-তে নতুন folder
`ml/`:
- `data/`: script, উৎসের বিবরণ, test set;
- `train/`: Kaggle notebook;
- `eval/`: মূল্যায়নের script;
- `serve/`: Hugging Face Space-এর Dockerfile আর server।

### সতর্কতা
- **ছোট model-এর বাংলা দুর্বল হতে পারে।** Base test-এ দেখে model বাছা হবে।
- **Hugging Face-এর free server অনেকক্ষণ অব্যবহৃত থাকলে ঘুমিয়ে পড়ে,** প্রথম অনুরোধে ~১ মিনিট লাগে। Fallback থাকায় doctor আটকাবেন না। Defense-এর আগে জাগিয়ে রাখতে হবে।
- **Kaggle-এর GPU-র সীমা** সপ্তাহে ~৩০ ঘণ্টা। এই কাজে যথেষ্ট।
- **Data-র license:** প্রতিটা উৎস শুরুতেই যাচাই।

### Test
- **Backend:**
  - rxParser-এর প্রতিটা fallback ধাপ: model বন্ধ, ভাঙা JSON, তালিকায় নেই এমন ওষুধ, Gemini বন্ধ।
  - Parse API-র role আর rate limit।
  - Drug import বারবার চালালেও ঠিক থাকে।
- **Frontend:** দ্রুত লেখা → ঘর পূরণ → চিহ্ন → save; রোগীর বাংলা সময়সূচি।
- **Model:** উপরের মূল্যায়ন।

### শেষ হলো কখন
- Doctor এক লাইন লিখে ঘর পূরণ করে save করতে পারেন। Model বন্ধ থাকলেও কাজ চলে।
- রোগী বাংলায় সময়সূচি দেখেন।
- পাঁচ পদ্ধতির তুলনার টেবিল তৈরি।
- `ml/` folder থেকে dataset, training আর মূল্যায়ন আবার চালানো যায়।

### যা হয়েছে (২০২৬-১২-০৬)
- **Data:** DGDA-র নিবন্ধিত ওষুধ আর Mendeley dataset মিলিয়ে ৫০,৯৭৩টা product, ২৫,৬২৮টা brand (`ml/data/SOURCES.md`)। Training-এর জন্য ১,৫০০টা লাইন বানানো, test-এর জন্য ১৫৭টা লাইন হাতে লেখা।
- **Model:** Qwen3-1.7B আর Qwen3-0.6B, দুটোই LoRA দিয়ে train। দুবার train করা হয়েছে, ফল ০.৩ পয়েন্টের মধ্যে মিলেছে। দুটো model আর adapter public: `huggingface.co/Mozahid501/healthnexus-med`।
- **ফল (`docs/ML-RESULTS.md`):** 1.7B ৭৯.১% থেকে ৯৩.০%-এ উঠেছে। Gemini ৯৩.৪%। ভুল generic আমাদের ০.৬%, Gemini-র ৪.৭%। Live-এ বসানোর দুই শর্তই পূরণ।
- **Serving:** Modal-এ (`ml/serve/modal_app.py`), 1.7B, ৪ core। প্রতি লাইনে median ৪.৫ সেকেন্ড। পুরো system-এ ১৫৭টার মধ্যে ১৫৪টা লাইন আমাদের model পড়েছে, field accuracy ৯২.১%।
- **Backend:** `POST /doctor/prescriptions/parse`, `backend/src/services/rx/` (retrieval, keys, rules, rxParser)। Model → Gemini → নিয়ম, প্রতিটা generic তালিকার সাথে যাচাই।
- **Frontend:** Doctor-এর "দ্রুত প্রেসক্রিপশন" box: model-এর পরিচয় আর test-এর ফল, উদাহরণ লাইন, Ctrl+Enter, কাজের ধাপ, আর প্রতিটা ওষুধের card (সকাল/দুপুর/রাত, তালিকায় যাচাই)। রোগী prescription-এ generic আর বাংলা সময়সূচি দেখেন।
- **Test:** backend ৫৬৪টা, frontend ৩৯১টা, সব pass।

**পরিকল্পনা থেকে যা বদলেছে, আর কেন:**
- **QLoRA → LoRA (fp16), Kaggle → Colab:** Kaggle-এর GPU queue ঘণ্টার পর ঘণ্টা আটকে ছিল। Colab-এর T4-এ 1.7B model LoRA দিয়েই আঁটে।
- **`drugs` table + `pg_trgm` → backend-এর ভেতরে trigram index (`backend/data/drug-index.json`):** একই মাপের মিল (word similarity), কিন্তু database migration লাগে না, আর Python-এর সাথে হুবহু মিল test দিয়ে যাচাই করা।
- **Hugging Face Space → Modal:** ২০২৬ থেকে Hugging Face-এ free CPU-তে Docker Space বানাতে PRO লাগে। Modal কেউ ব্যবহার না করলে নিজে বন্ধ হয়, খরচ মাসের free credit-এর মধ্যে।
- **JSON grammar বন্ধ:** প্রতি লাইনে ১–২ সেকেন্ড বাঁচায়। Model grammar ছাড়াই সব test লাইনে সঠিক JSON দিয়েছে, আর backend প্রতিটা উত্তর যাচাই করে।
- **সময়সীমা ৮ → ১০ সেকেন্ড:** CPU-তে 1.7B-এর জন্য।
- **"নিজের model + RAG" আলাদা সারি নেই:** retrieval সবসময় চালু, তাই তুলনা চারটা: নিয়ম, base, আমাদের model, Gemini।

---

## ৫. Phase ৪ — Doctor-এর "Ask the chart" (RAG)

### লক্ষ্য
Consent পাওয়ার পর doctor chart-এ সরাসরি প্রশ্ন করবেন, যেমন "এই রোগীর কি আগে কিডনির সমস্যা ছিল?"। উত্তর আসবে শুধু রোগীর নিজের record, prescription আর lab report থেকে, **প্রতিটা দাবির পাশে উৎস দিয়ে**: [ভিজিট, মার্চ ২০২৬], [CBC রিপোর্ট]। উৎসে click করলে সেই record খুলবে। Record-এ উত্তর না থাকলে সরাসরি বলবে: "record-এ এ বিষয়ে কিছু নেই।"

### কীভাবে
1. **টুকরো করা আর embed:** প্রতিটা ভিজিট, prescription আর lab report ছোট ছোট টুকরো করা হবে। প্রতিটা টুকরোর embedding তৈরি হবে Gemini-র embedding model দিয়ে, যা বাংলা আর ইংরেজি দুটোই বোঝে।
   - **নতুন record এলে:** save-এর পরে embed হবে, ব্যর্থ হলেও save আটকাবে না।
   - **পুরনো record:** একটা backfill script দিয়ে।
2. **নতুন table `record_chunks`:** এতে থাকবে রোগী, উৎসের ধরন আর id, তারিখ, আর embedding।
   - **টুকরোর লেখা আলাদা করে রাখা হবে না।** দরকারের সময় encrypted মূল record থেকে পড়া হবে, তাই নতুন কোনো খোলা লেখা database-এ জমবে না।
   - রোগীর account মুছলে এগুলোও মুছে যাবে।
3. **খোঁজা (hybrid):** অর্থ মিলিয়ে (embedding) আর শব্দ মিলিয়ে (Postgres full-text), দুটো মিলিয়ে সেরা কয়েকটা টুকরো বাছা হবে।
   - খোঁজা সবসময় **শুধু একজন রোগীর** data-য়, কয়েকশো টুকরোর মধ্যে। তাই আলাদা vector database বা `pgvector` লাগবে না, সাধারণ Postgres-এই হবে। এতে test-এর local database-ও আগের মতো চলবে।
4. **উত্তর লেখা:** নাম, UHID আর ফোন বাদ দিয়ে খুঁজে পাওয়া টুকরোগুলো Gemini-কে দেওয়া হবে, নির্দেশ থাকবে "এর বাইরে কিছু বলবে না, প্রতিটা দাবির পাশে উৎসের নম্বর দেবে"।
   - Backend যাচাই করবে, উত্তরে শুধু খুঁজে পাওয়া উৎসের নম্বরই আছে কি না। বানানো উৎস থাকলে সেটা বাদ যাবে।

### নিয়ম
- শুধু সক্রিয় consent, nominee বা emergency session থাকলে প্রশ্ন করা যাবে। Emergency-তেও চলবে, কারণ এটা শুধু পড়া।
- প্রতিটা প্রশ্ন audit log-এ যাবে, রোগী তাঁর access log-এ দেখবেন।
- Rate limit থাকবে।
- **অন্য রোগীর data কখনো আসবে না।** এর জন্য আলাদা security test থাকবে।

### মূল্যায়ন
Seed-এর রোগীদের নিয়ে ৪০টা প্রশ্নের একটা set, প্রতিটার সঠিক উৎস জানা। মাপা হবে:
- ঠিক উৎস প্রথম ৫টার মধ্যে এল কত শতাংশে (hit@5);
- উৎস-চিহ্ন ঠিক কত শতাংশে;
- record-এ উত্তর না থাকলে model সৎভাবে "নেই" বলল কত শতাংশে।

ফলাফল যাবে `docs/ML-RESULTS.md`-এ।

### সতর্কতা
- **Privacy:** খুঁজে পাওয়া লেখা Gemini-তে যায়। De-identify করেই পাঠানো হবে, তবে free-text-এর ভেতরে পরিচয় লুকিয়ে থাকতে পারে। Report-এ এটা সীমাবদ্ধতা হিসেবে লেখা হবে।
- **PDF:** Lab report-এর PDF থেকে শুধু লেখা বের করা হবে। স্ক্যান করা ছবি (OCR) এখন বাদ।
- **Gemini-র দৈনিক সীমা:** Free tier-এর সীমা আছে। Demo-র জন্য যথেষ্ট।

### শেষ হলো কখন
- Doctor chart-এ প্রশ্ন করলে উৎসসহ উত্তর আসে। উৎসে click করলে record খোলে।
- Record-এ না থাকলে "নেই" বলে।
- Consent ছাড়া প্রশ্ন করা যায় না, আর প্রতিটা প্রশ্ন audit-এ যায়।
- মূল্যায়নের টেবিল তৈরি।

### যা হয়েছে (২০২৬-১২-০৭)
- **Backend:** `POST /doctor/patients/:id/ask` (`backend/src/modules/doctor/chart/`)। Consent, nominee বা emergency session লাগে; audit-এ `chart_question` যায়, প্রশ্নের লেখা নয়। Rate limit ডাক্তার-প্রতি ১৫ মিনিটে ৩০টা। ডাক্তারের প্রশ্নও de-identify হয়।
- **টুকরো:** profile (অ্যালার্জি, দীর্ঘমেয়াদি রোগ), ভিজিট, prescription আর lab report-এর লেখা। নাম, ফোন আর আইডি সরিয়ে।
- **খোঁজা:** শব্দ (BM25, নিজের লেখা) + অর্থ (`gemini-embedding-001`), rank fusion দিয়ে মেলানো। `record_chunks`-এ শুধু embedding আর keyed hash, লেখা নয়।
- **উত্তর:** Gemini, প্রতিটা কথার পাশে [n]। বানানো উৎস-নম্বর বাদ; উৎস ছাড়া উত্তর হলে "রেকর্ডে নেই"। Gemini না থাকলে শুধু মিলে যাওয়া অংশ দেখায়।
- **Frontend:** chart-এ "প্রশ্ন করুন" ট্যাব। উদাহরণ প্রশ্ন, উৎস-নম্বরে click করলে উৎস চিহ্নিত হয়, "রেকর্ডে খুলুন"। রোগী আর admin-এর audit পাতায় "রেকর্ড নিয়ে প্রশ্ন করেছেন"।
- **মূল্যায়ন (`docs/ML-RESULTS.md` §৯):** ৪২টা প্রশ্ন। ঠিক উৎস প্রথম ৫টায়: শুধু শব্দে ৭৬.৫%, শব্দ+অর্থে ১০০%। উত্তরযোগ্য প্রশ্নে ঠিক উৎসসহ উত্তর ১০০%। উত্তর নেই এমন প্রশ্নে "নেই" ১০০% (নিয়ম: record-এ উল্লেখ না থাকাকে "না" ধরা যাবে না)।

- **Test:** backend ৫৯২টা, frontend ৩৯৩টা, সব pass। নতুন: অন্য রোগীর data কখনো আসে না, consent ছাড়া চলে না, নাম/ফোন/UHID Gemini-তে যায় না, বানানো উৎস বাদ যায়।

**পরিকল্পনা থেকে যা বদলেছে:**
- **Embedding save-এর সময় নয়, প্রথম প্রশ্নের সময়:** record বদলালে keyed hash দিয়ে ধরা পড়ে, শুধু সেই টুকরো আবার embed হয়। তাই backfill script বা save-এর সাথে জোড়া কাজ লাগে না।
- **Postgres full-text-এর বদলে নিজের BM25:** একজন রোগীর কয়েক ডজন টুকরো, memory-তেই দ্রুত; বাংলা শব্দও একইভাবে ভাঙে।
- **Profile-ও উৎস:** অ্যালার্জি আর দীর্ঘমেয়াদি রোগের প্রশ্ন এখান থেকেই আসে।

---

## ৬. Phase ৫ — রোগীর Android app

### লক্ষ্য
রোগী ফোনেই নিজের record দেখবেন, আর OTP মুখে না বলে **app-এ এক চাপে অনুমতি** দেবেন।

### পদ্ধতি
**Capacitor:** এখনকার React code থেকে Android app। শুধু রোগীর অংশ থাকবে। Backend আর database একই, ওয়েবসাইটও আগের মতো চলবে।

### Version 1-এর feature
| # | Feature | বিবরণ |
|---|---|---|
| 1 | Login | ফোন বা email আর password। Phase ১-এর registration। |
| 2 | **Push + Approve/Deny** | Doctor access চাইলে ফোনে notification যাবে। রোগী fingerprint দিয়ে "অনুমতি দিন" চাপবেন, OTP লাগবে না। **SMS OTP আগের মতোই backup থাকবে।** |
| 3 | QR Health Card | QR-এ **শুধু UHID** থাকবে, কোনো রোগের তথ্য না। Doctor scan করবেন বা UHID টাইপ করবেন। |
| 4 | রিপোর্ট আর prescription | দেখা আর download |
| 5 | কে data দেখেছে + access বন্ধ | Phase ২-এর লাল চিহ্ন আর "ভুল ছিল" বাটনও থাকবে |
| 6 | Nominee পরিচালনা | Phase ২ থেকে |
| 7 | PIN / fingerprint lock | App খুলতে |
| 8 | Health Assistant | এখনকার chat, বাংলা আর ইংরেজি |
| 9 | **ওষুধের সময়সূচি আর reminder** | Phase ৩-এর structured prescription থেকে: "সকাল ৮টায় Napa ১টা, খাবারের পরে"। ফোনেই local notification, server লাগবে না। |

### Backend-এ যা লাগবে
- **CORS:** এখন শুধু একটা origin চলে (`backend/src/app.ts`)। App-এর origin যোগ করতে একাধিক origin-এর তালিকা লাগবে।
- **Push:** Firebase Cloud Messaging (বিনামূল্যে)। নতুন table `device_tokens`। Push-এ **কোনো রোগের তথ্য থাকবে না**, শুধু "একজন doctor access চেয়েছেন"।
- **Approve endpoint:** `POST /consent/requests/:id/approve`। রোগীর login লাগবে। এতে OTP ছাড়াই session খুলবে, আর audit-এ লেখা থাকবে "app থেকে অনুমোদন"।
- **Token রাখা:** এখন ব্রাউজারের localStorage-এ থাকে (`frontend/src/stores/auth.ts`)। App-এ থাকবে ফোনের secure storage-এ।

### সতর্কতা
- **Render-এর বিনামূল্যের server** ঘুমিয়ে গেলে প্রথম request দেরি করে। Keep-alive আছে, তবু push আসতে দেরি হতে পারে।
- **Play Store:** একবার $25, health app-এর জন্য বাড়তি declaration লাগে, আর নতুন personal account-এ store-এ দেওয়ার আগে testing-এর শর্ত আছে। তাই আপাতত **APK**। Store পরে।
- Doctor desktop-এ থাকলে QR scan করতে webcam বা ফোন লাগবে। UHID টাইপ করার সুযোগও থাকবে।

### শেষ হলো কখন
- আসল Android ফোনে APK install করে প্রতিটা feature চালানো যায়
- Push এলে Approve করলে doctor-এর screen-এ chart খোলে
- App বন্ধ থাকলে SMS OTP দিয়ে আগের মতো কাজ চলে

---

## ৭. পরে (এখন বাদ)

- **Family / guardian account:** এক ফোনে বাচ্চা বা বয়স্কের account। অন্যের হয়ে অনুমতি দেওয়ার আলাদা নিয়ম লাগবে।
- **হাতে লেখা prescription-এর ছবি থেকে পড়া (OCR):** Mendeley-তে বাংলাদেশি হাতে লেখা prescription-এর dataset আছে। Phase ৩-এর model-এর সাথে জুড়ে দেওয়া যায়।
- **Offline emergency card:** রক্তের গ্রুপ আর allergy, lock screen-এ
- **বাংলায় কথা বলে assistant**
- **সরকারি BMDC, DGHS আর NID-এর সাথে আসল যাচাই**

---

## ৮. Report আর viva-র সাথে মিল

- জমা দেওয়া report-এ: email আর NID বাধ্যতামূলক (FR01, UC-01, TC-01, ছবি 5.12), mobile app scope-এর বাইরে (1.1.4), emergency access নেই (6.3-এর ৫ নম্বর)।
- **v2 live করলে** defense-এ বলতে হবে: *"Report-এর limitation আর future work-এর এই অংশগুলো এখন করা হয়েছে।"* Report বদলানোর দরকার নেই।
- **Viva-তে বলার মতো:**
  - NID: *"আগে শুধু ডুপ্লিকেট আটকাত, যাচাই হতো না। এখন optional আর encrypted, আর পরিচয় যাচাই হয় ফোন OTP দিয়ে।"*
  - Emergency: *"স্বাভাবিক অবস্থায় রোগীর অনুমতি ছাড়া কিছু খোলে না। জরুরি অবস্থায় আগে nominee-র অনুমতি, না পেলে break-glass। রোগী সাথে সাথে জানেন, আর admin যাচাই করেন। জীবন বাঁচানো আগে, জবাবদিহি পরে।"*
  - AI: *"যেখানে বড় সাধারণ model দরকার, যেমন chat আর summary, সেখানে Gemini। যেখানে স্থানীয় জ্ঞান, privacy আর খরচ গুরুত্বপূর্ণ, যেমন দেশি prescription বোঝা, সেখানে নিজের train করা model। তার ভুল ধরে সরকারি ওষুধের তালিকা থেকে নিজের retrieval। তিনটার তুলনা মেপে দেখানো হয়েছে।"*

---

## ৯. সিদ্ধান্ত

২০২৬-১২-০৪-এ তুমি আমার প্রস্তাবগুলোই মেনে নিয়েছ:

| # | প্রশ্ন | সিদ্ধান্ত |
|---|---|---|
| 1 | Final defense কবে? | এখনো জানা নেই (এর উপর ঠিক হবে কোন phase পর্যন্ত যাবে) |
| 2 | Break-glass-এ doctor record বা prescription লিখতে পারবেন? | না, শুধু পড়া |
| 3 | প্রতিটা emergency-তে nominee-দের SMS যাবে? (খরচ) | হ্যাঁ |
| 4 | সীমা: সাধারণ doctor ২, emergency department ১০, admin যাচাই ২৪ ঘণ্টায় | এভাবেই |
| 5 | SMS-এর দৈনিক সীমা | ২০০ (`SMS_DAILY_LIMIT`-এর default, `v2`-তে বদলানো হয়েছে) |
| 6 | APK নাকি Play Store? | আপাতত APK |

২০২৬-১২-০৫-এর আলোচনা:

| # | প্রশ্ন | সিদ্ধান্ত |
|---|---|---|
| 7 | AI-তে শুধু Gemini, নাকি নিজের কিছু? | Gemini থাকবে, **নিজের model আর RAG-ও** যোগ হবে |
| 8 | ক্রম | Phase ৩ নিজের model আর ওষুধের RAG → Phase ৪ Ask the chart → Phase ৫ app |
| 9 | ওষুধের data | DIMS খোলা না, তাই DGDA (সরকারি) + Mendeley + Bangla-MedER। DIMS শুধু হাতে মেলানোর কাজে। |
| 10 | Test set যাচাইয়ে doctor | এখনো ঠিক হয়নি (পাওয়া গেলে মূল্যায়ন আরো শক্ত হবে) |
| 11 | Render-এর environment | দেখা হয়েছে: `OTP_MODE=real`, `SMS_API_KEY` আছে, `SMS_DAILY_LIMIT` নেই (`v2`-তে ২০০ ধরা হবে)। `v2`-এর জন্য Render-এ কিছু বদলাতে হবে না, শুধু migration। |

# HealthNexus BD — Version 2 Plan

> **অবস্থা:** Phase ১ আর ২ শেষ (`v2` branch, ২০২৬-১২-০৪)। Phase ৩ (app) বাকি। কিছুই merge বা live হয়নি।
> **কী আছে:** রোগীর registration সহজ করা, জরুরি অবস্থায় access (nominee আর break-glass), রোগীর Android app।
> **কী নেই (পরে হবে):** family account, ওষুধের reminder, offline emergency card, বাংলায় কথা বলা assistant।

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
| **৩** | রোগীর Android app | ৭–১০ দিন | সবচেয়ে বড় কাজ। আগের দুই phase-এর API-ই ব্যবহার করবে। |
| **৪** | পরে: family, reminder, emergency card, voice | — | এখন বাদ |

**মোট আন্দাজ: ৩ সপ্তাহের মতো।** Defense-এর তারিখ জানলে দেখা যাবে কোন phase পর্যন্ত সম্ভব। সময় কম হলে আগে Phase ১ আর ২।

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

## ৪. Phase ৩ — রোগীর Android app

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

## ৫. Phase ৪ — পরে (এখন বাদ)

- **Family / guardian account:** এক ফোনে বাচ্চা বা বয়স্কের account। অন্যের হয়ে অনুমতি দেওয়ার আলাদা নিয়ম লাগবে।
- **ওষুধের reminder:** prescription থেকে
- **Offline emergency card:** রক্তের গ্রুপ আর allergy, lock screen-এ
- **বাংলায় কথা বলে assistant**
- **সরকারি BMDC, DGHS আর NID-এর সাথে আসল যাচাই**

---

## ৬. Report আর viva-র সাথে মিল

- জমা দেওয়া report-এ: email আর NID বাধ্যতামূলক (FR01, UC-01, TC-01, ছবি 5.12), mobile app scope-এর বাইরে (1.1.4), emergency access নেই (6.3-এর ৫ নম্বর)।
- **v2 live করলে** defense-এ বলতে হবে: *"Report-এর limitation আর future work-এর এই অংশগুলো এখন করা হয়েছে।"* Report বদলানোর দরকার নেই।
- **Viva-তে বলার মতো:**
  - NID: *"আগে শুধু ডুপ্লিকেট আটকাত, যাচাই হতো না। এখন optional আর encrypted, আর পরিচয় যাচাই হয় ফোন OTP দিয়ে।"*
  - Emergency: *"স্বাভাবিক অবস্থায় রোগীর অনুমতি ছাড়া কিছু খোলে না। জরুরি অবস্থায় আগে nominee-র অনুমতি, না পেলে break-glass। রোগী সাথে সাথে জানেন, আর admin যাচাই করেন। জীবন বাঁচানো আগে, জবাবদিহি পরে।"*

---

## ৭. সিদ্ধান্ত

২০২৬-১২-০৪-এ তুমি আমার প্রস্তাবগুলোই মেনে নিয়েছ:

| # | প্রশ্ন | সিদ্ধান্ত |
|---|---|---|
| 1 | Final defense কবে? | এখনো জানা নেই (এর উপর ঠিক হবে কোন phase পর্যন্ত যাবে) |
| 2 | Break-glass-এ doctor record বা prescription লিখতে পারবেন? | না, শুধু পড়া |
| 3 | প্রতিটা emergency-তে nominee-দের SMS যাবে? (খরচ) | হ্যাঁ |
| 4 | সীমা: সাধারণ doctor ২, emergency department ১০, admin যাচাই ২৪ ঘণ্টায় | এভাবেই |
| 5 | SMS-এর দৈনিক সীমা | ২০০ (`SMS_DAILY_LIMIT`-এর default, `v2`-তে বদলানো হয়েছে) |
| 6 | APK নাকি Play Store? | আপাতত APK |

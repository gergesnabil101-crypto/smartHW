# نقطة استئناف المشروع — 2026-11-30

## 🚀 الحالة الحالية (آخر تحديث: 30 نوفمبر)

- **دخول جوجل — حل نهائي برمجي بالكامل**: الـ native GMS لسه بيرمي `DEVELOPER_ERROR` رغم تسجيل **كل** الشهادات (كلاسيكي `6b85f807` + كمّي `cdc75c21` + رفع `3ae068` — SHA-1 وSHA-256) ومفعّل كل الـ APIs. الحل: **مسار ويب يتجاوز الشهادات خالص**:
  - `public/auth.html` منشورة على `gen-lang-client-0552360485.firebaseapp.com/auth.html` (دومين authorized مسبقاً — `firebase deploy --only hosting`)
  - `POST /api/auth/mobile-google-session` (يستقبل Firebase ID token → يعمل custom token → Firestore `mobile_auth_sessions/{session}`) + `GET` (التطبيق يقرأه — one-shot، TTL 10 دقايق) — على السيرفر `mosahah-api-00020-sd6+`
  - `googleAuth.ts`: الـ native بيحاول الأول، وأي فشل (DEVELOPER_ERROR/Play services) → `signInWithGoogleWeb()` تلقائياً — يفتح المتصفح → polls → `signInWithCustomToken` — **يشتغل حتى في Expo Go**
  - ⚠️ لو الويب فلو رفض — خطأ جوجل الحقيقي هيبان في المتصفح (consent screen/testing mode) — ده التشخيص النهائي
- **اشتراكات سنوية**: كل منتج من الـ ١٠ محتاج **base plan ثاني بمعرّف `yearly`** + فترة فوترة سنوية + السعر (شهري ×١٠ — جدول في المحادثة). الكود بيختار خطة `yearly` تلقائياً لما المستخدم يختار «سنوي» (`subscriptionOfferDetails` → `offerToken`/`P1Y`)، والسيرفر بيسجّل `billing_cycle` + حصة ×١٢ من `offerDetails.basePlanId`
- **إقران صور الأسئلة**: `EXTRACTION_INSTRUCTIONS` بيطلب `imageBox` [ymin,xmin,ymax,xmax] (0-1000) + `imagePage` لأي سؤال له شكل → `POST /api/images/crop-question-figures` بيقصّه (jimp) — للـ PDF بيعرض الصفحة بـ pdfjs+@napi-rs/canvas أولاً → `Question.image` (بتنعرض في `QuestionCard` أصلاً)
- **إشعارات لحظية**: `onSnapshot` بدل `getDocs` في `(teacher)/index.tsx` و `take/[id].tsx` — توصل فوراً
- **فراغ تحت شريط التبويبات اتصلّح**: كان inset مضاعف (Screen + tab bar) — `Screen` بقى ياخد `edges` prop وشاشات التبويبات بتستثني `bottom` + هوامش جانبية 16→10 في شاشة الاختبارات
- **⚠️ مهم — `eas update` لازم `--platform android`**: `--platform=all` بيفشل (react-native-web مش في package.json — اتثبت `--no-save` محلياً كاحتياط)
- **deps جديدة على السيرفر**: `jimp` + `@napi-rs/canvas` (في package.json+lockfile — `npm ci` في Docker شغال)
- **آخر deploy سيرفر**: `mosahah-api-00020-sd6` (جسر جوجل) — القص والسنوي محتاجين redeploy (جاري)
- **⚠️ قواعد Firestore لقاعدتين**: التطبيق يستخدم قاعدة مسماة `ai-studio-3e658ca0-5c16-45ce-bb53-8aced7836d45` — `firebase.json` صار array يُنشر للقاعدتين معاً (`(default)` + المسماة). المسماة كانت على ruleset أقدم ورفض `teachers`/`teacher_direct`. الملف المحلي = دمج الاثنين (يشمل `chunks`, `quiz_media`, `is_chunked`)
- **جرس إشعارات في الهيدر**: `NotificationBell.tsx` (badge + dropdown، onSnapshot لحظي، dismiss عبر AsyncStorage `teacher_notif_dismissed`) — في `headerRight` لتبويبات المعلم؛ اتشالت الكروت من قائمة الاختبارات
- **إصلاح فراغ علوي مضاعف**: الـ header + `Screen` كانوا بيضيفوا top inset معاً — شاشات التبويبات `edges={['left','right']}` وشاشات الـ stack ذات الهيدر `edges={['left','right','bottom']}`
- **آخر commit**: `e06b349`

## 📋 2026-11-28 — الحالة السابقة

- **إصدار internal testing شغال** — المدرسون ينزّلونه من رابط الاختبار (يحتاج إيميلاتهم في قايمة المختبِرين)
- **١٠ منتجات اشتراك اتعملوا يدوياً على Play Console** — IDs بصيغة صغيرة `token_1m`…`pro_token_10m` + خطة `monthly` + أسعار ٢٠٠/٢٥٠ للمليون
- **SHA-1 توقيع جوجل اتسجّل في Firebase** (`6b85f807...` — المفتاح الكلاسيكي من App integrity)
- **⚠️ درس مهم — fingerprint runtime**: حقل `extra` في app.json **بيدخل في حساب الـ fingerprint**. أي تعديل عليه = runtimeVersion جديد = التحديثات OTA مابتوصلش للبنايات القديمة! عشان كده `googleWebClientId` اتحط كـ **EAS env var** (`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` على بيئتي production+preview) — بيتحقن في الحزمة بدون تغيير البصمة. القاعدة: **متحطش حاجة جديدة في `extra` إلا لو ناوي تعمل بناية جديدة** — القيم المتغيرة ليها EAS env vars (بيئات eas.json اتظبطت `"environment"` لكل profile)
- **OTA publish يعمل هكذا**: `eas update --environment <بيئة> --platform android --branch <فرع> --message "..."` — `--platform=all` بيفشل (react-native-web مش متسطّب) — و`eas` متسطّب جلوبال (`eas` مباشرة مش npx — npx بيعلّق على الجهاز ده)
- **Play Developer API اتخلى عنه** — صفحة API access مش لاقيها المستخدم؛ المنتجات اتعملت يدوياً
- **الباقي**: دخول جوجل يتجرّب بعد وصول OTA `858321de` → لو اشتغل → ترقية للإصدار العلني

## 📋 2026-11-26 — الحالة السابقة

- **🎉 أول إصدار على Google Play اتقبل**: إصدار `1.0.0` (versionCode **7**) على **internal testing** — التطبيق `com.gergesnabil.mosahah` في إدخال Play Console **الجديد** (القديم اتمسح — كان محجوز على اسم غلط `com.gergesnabil101.mosahah`)
- **السيرفر منشور**: revision `mosahah-api-00018-cpg`
- **APK المعاينة الأخير** (فيه كل حاجة): `f304035f` — https://expo.dev/artifacts/eas/kp3oVg-6Jjjmzlnh8C1lXrC60vzIF-WckpJhW0bPi6E.apk
- **AAB versionCode 7 المنشور**: `1d1326d2` — https://expo.dev/artifacts/eas/18Jy0FV1wPp-480zvyDDDqj8o5QoHXtMkC3HrWC4D0Y.aab
- **آخر commit**: `28affeb` — expo-updates
- **⚠️ Play Console**: versionCode 6 اتستهلك (رُفع وماتحفظش في إصدار) — جوجل بتحجز الأرقام نهائياً؛ القاعدة: Upload → استنى المعالجة → تأكد ظهور الـ bundle → **Save** قبل أي حاجة
- **القادم — خطوتان يدويتان (دقيقتين) ثم كل شيء برمجي**:
  1. Play Console → Setup → API access → Link a Google Cloud project → اختار **FRISR PROJECT** (`gen-lang-client-0552360485`)
  2. نفس الصفحة → Service accounts → `play-submit@gen-lang-client-0552360485.iam.gserviceaccount.com` → Grant access → **Admin** (أو: View app info + Manage orders/subscriptions + Manage store presence)
  3. بعدها أنا أنشئ منتجات الاشتراك الـ١٠ عبر `monetization.subscriptions.create` (IDs في store-listing.md)
- **مفتاح SA جاهز محلياً**: `mobile/google-play-service-account.json` (gitignored — يفعّل `eas submit` لاحقاً)
- **بعد المنتجات**: ترقية الإصدار لـ production (نفس الخطوات + مراجعة جوجل)

## ✅ دفعة 2026-11-26 (commits `6e53185` `28affeb`)

- **زر العين مش بيغطي النص**: `paddingLeft: 44` تحت زر 👁️ في `Input.tsx` للحقول الآمنة
- **تسعير تلقائي بالكامل**: اتشال `plan_prices` override من `subscription.tsx` — شهري = ملايين × سعر المليون لكل نظام، سنوي = ×١٠ (شهرين مجاناً)
- **مضاعفات الأنظمة مؤكدة**: `computeBillableTokens` بيطبق مضاعف كل نظام على النموذج الفعلي المستخدم (`isProModel`) ومتغذّى من `platform_config/pricing`
- **برومبت الاستخراج اتعزّز** (`EXTRACTION_INSTRUCTIONS` في `AiGenerateSheet.tsx`): قراءة بأقصى دقة للمرفقات + الكلمات بلون مختلف/مظللة (غالباً بتعلّم الإجابة الصح) + الممسوحة وخط اليد
- **expo-updates ~58**: `runtimeVersion: fingerprint` + `updates.url` + قناتا `preview`/`production` في eas.json — تعديلات JS بعد كده توصل OTA بـ `eas update --channel <قناة>` بدون بناية
- **توثيق Expo**: الباسورد مش شغال مع `loginAsync` (الحساب غالباً Google-SSO) — الحل: Personal Access Token من expo.dev → `EXPO_TOKEN` env var (`eas whoami`/`build`/`update` كلهم شغالين بيه)

## ✅ دفعة 2026-11-25 — مزايا المستخدم الستة (commit `30e94c7`)

- **بحث في قائمة الاختبارات**: خانة بحث باسم الاختبار فوق شريط المجلدات (مفتاح i18n `searchQuiz`)
- **اختيار المجلد في إعدادات الاختبار**: رقائق «بدون مجلد» + مجلدات المعلم — يحفظ `folder_id`
- **محاولة واحدة افتراضياً**: اختبار جديد `maxAttempts: 1` — المعلم يقدر يعدّله أو يفرّغه لـ«بلا حد»
- **إظهار كلمة السر**: `Input.tsx` بيضيف زر 👁️ تلقائياً لأي حقل `secureTextEntry` (دخول/تسجيل/استعادة)
- **رصيد التوكنز في بيانات الحساب (أدمن)**: سطر 💎 يعرض المتبقي (quota − used) لكل حساب له باقة — quota = `custom_tokens_millions×1e6 + extra_tokens` (نفس حساب شريط المعلم)
- **رسالة ولي الأمر**: نص `sendWhatsApp` في `results.tsx` اتكتب تاني بنفس أسلوب نسخة AI Studio (`buildParentResultOnlyWhatsAppMessage` في `src/utils/studentPaperExport.ts`) — تحية رسمية + مادة + تاريخ + تقدير (ممتاز/جيد جداً/جيد/يحتاج متابعة) + توقيع

## ✅ دفعة 2026-11-25 مساءً — جذر مشكلة «الأيام المتبقية» اتكشف واتحلّ (commits `f026be6` `f8e3d62` `a4ba9d2` — منشورة)

- **الجذر**: `data/registered_users.json` (١.٢MB بتاريخ ٣١ أكتوبر) كان متخزّن في Git وبيتحط في صورة Docker عبر `COPY . .` — كل instance جديد كان يبدأ بسنابشوت قديم والـ self-heal يرجّع تواريخه المنتفخة فوق Firestore الصح → تصليحات الأدمن بتتمحي بعد كل deploy
- **الإصلاح**: `data/` في `.dockerignore` + `COPY data` اتشال من Dockerfile + الملف اتشال من تتبع git (فيه PII) + الـ heal بقى one-shot عبر `end_date_healed` + الحساب المنتهي تاريخياً مش «active» في التصنيف (سيرفر + `categoryOf`) + `subscription_start_date/duration` بيتسجلوا في مسار الموافقة
- **إصلاح بيانات Firestore يدوياً عبر REST** (IAM cloud-platform bypass): ٥ حسابات منتهية → `expired` • `emadws13` → end ٢٥ نوفمبر (منتهي) • `merohafez477` → end ٣٠ نوفمبر (متبقي ٥ أيام) — كلهم حسب تأكيد المستخدم «٣٠ يوم»
- **🔑 مفتاح Gemini اتسرّب في commit** (`_patch_env2.cjs`) → اتدوّر: جديد `AIzaSyCvI1Uvw...` منشور على Cloud Run، القديم `AIzaSyA8B2HBB...` **محذوف**، الملفات المؤقتة اتشالت من الريبو
- **أدوات REST بدون gcloud** (gcloud بيعلّق كتير): قراءة/كتابة Firestore كاملة عبر `firestore.googleapis.com` بالـ OAuth token (IAM owner بيتخطى القواعد) — قاعدة البيانات `ai-studio-3e658ca0-5c16-45ce-bb53-8aced7836d45` مش `(default)`

## ✅ دفعة 2026-11-24 — دفعة الإصلاحات السبعة (منشورة)

- **عداد التجريبيين = 9 وهمي**: العميل كان بيحط كل حد مش active في "trial" — دلوقتي `categoryOf` نسخة من منطق السيرفر: تجريبي فقط داخل نافذة 5 أيام (`trial_extended_until || created_at+5d`) أو طلب معلق — المنتهي بيروح "مغلق"
- **الأيام المتبقية**: الـ self-heal اتقيّد بـ `subscription_duration_days` (أو 370 يوم لما مفيش) — مبقاش يرجّع تواريخ منتفخة/قديمة من الـ JSON فوق تفعيل جديد صحيح + `subscription_start_date` بيتحفظ دلوقتي في التفعيل اليدوي وفي sync payload
- **«مفتاح API غير صالح» الزائف**: `handleAiError` + الفحص الداخلي كانوا بيحوّلوا **أي** خطأ 400 لرسالة المفتاح — الخطأ الحقيقي (payload/model/schema) بقى يظهر بنصه الفعلي
- **«تعذر قراءة الملف» للـ PDF**: `DocumentPicker base64:true` كان بيفشل بصمت على الملفات الكبيرة — القراءة بقت عبر `expo-file-system/legacy` `readAsStringAsync`
- **تحديد صفحات PDF**: حقلين «من صفحة / إلى صفحة» يظهروا للـ PDF — بتتحقق + تعليمة صفحات بتتضاف للـ prompt
- **زر 📋 طلبات المكرر**: اتشال من toolbar أداة المستخدمين (موجود في profile.tsx أصلاً)
- **استهلاك اليوم**: الإصلاح كان في `91c8324` أصلاً — الـ APK القديم ماكانش فيه — البناية الجديدة فيه. **لو لسه فاضي على النسخة الجديدة**: غالباً قواعد `token_usage_logs` مش منشورة — `firebase deploy --only firestore:rules`

## ✅ دفعة 2026-11-24 — دفعة الإصلاحات السبعة (منشورة)

- **عداد التجريبيين = 9 وهمي**: العميل كان بيحط كل حد مش active في "trial" — دلوقتي `categoryOf` نسخة من منطق السيرفر: تجريبي فقط داخل نافذة 5 أيام (`trial_extended_until || created_at+5d`) أو طلب معلق — المنتهي بيروح "مغلق"
- **الأيام المتبقية**: الـ self-heal اتقيّد بـ `subscription_duration_days` (أو 370 يوم لما مفيش) — مبقاش يرجّع تواريخ منتفخة/قديمة من الـ JSON فوق تفعيل جديد صحيح + `subscription_start_date` بيتحفظ دلوقتي في التفعيل اليدوي وفي sync payload
- **«مفتاح API غير صالح» الزائف**: `handleAiError` + الفحص الداخلي كانوا بيحوّلوا **أي** خطأ 400 لرسالة المفتاح — الخطأ الحقيقي (payload/model/schema) بقى يظهر بنصه الفعلي
- **«تعذر قراءة الملف» للـ PDF**: `DocumentPicker base64:true` كان بيفشل بصمت على الملفات الكبيرة — القراءة بقت عبر `expo-file-system/legacy` `readAsStringAsync`
- **تحديد صفحات PDF**: حقلين «من صفحة / إلى صفحة» يظهروا للـ PDF — بتتحقق + تعليمة صفحات بتتضاف للـ prompt
- **زر 📋 طلبات المكرر**: اتشال من toolbar أداة المستخدمين (موجود في profile.tsx أصلاً)
- **استهلاك اليوم**: الإصلاح كان في `91c8324` أصلاً — الـ APK القديم ماكانش فيه — البناية الجديدة فيه. **لو لسه فاضي على النسخة الجديدة**: غالباً قواعد `token_usage_logs` مش منشورة — `firebase deploy --only firestore:rules`

## 📌 خطوات المستخدم المعلقة

1. **Play Console**: التطبيق اتعمل ✅ (`مصحح الواجبات الذكي` / `com.gergesnabil.mosahah`) — الباقي: رفع الـ AAB على internal testing + تعبئة صفحة المتجر (كل النصوص في `mobile/store-assets/store-listing.md`) + ٦ لقطات شاشة
2. **Firebase SHA-1**: اتعمل ✅ عبر API — البصمة `3ae068...c3327d` مسجلة، دخول جوجل شغال على الـ APK

## ✅ دفعة 2026-11-23 — مشروع EAS اتربط + بناية preview

- المشروع اتربط: `smart-homework-grader` @ `gergesnabil101` — projectId `629e3471-3c32-49ee-ade2-20df3144bfaf`
- **Build preview خلص**: `7f0846c3-fd77-4340-bb22-e29f3d20ffc9` — APK في الأعلى
- keystore في السحابة: SHA-1 `3ae068d65e9d6b4bb5841574aabf1a7c75c3327d` / SHA-256 `57cb0f5c820e608f5f25198a3aa3a1555f3468643d8da9b2d9eb60f3ec9d7943`
- `development` profile محتاج `expo-dev-client` (مش متسطّب) — `preview` بيدي نفس APK الإنتاج
- eas-cli بيتحمّل كل مرة عبر npx (~٢٥ دقيقة على الجهاز) — يستاهل `npm i -g eas-cli`

- المشروع اتربط: `smart-homework-grader` @ `gergesnabil101` — projectId `629e3471-3c32-49ee-ade2-20df3144bfaf` (اتكتب في app.json — **مش مرفوع لـ git لسه**)
- **Build ID: `7f0846c3-fd77-4340-bb22-e29f3d20ffc9`** — https://expo.dev/accounts/gergesnabil101/projects/smart-homework-grader/builds/7f0846c3-fd77-4340-bb22-e29f3d20ffc9
- keystore اتولّد في السحابة — بعد البناء: `eas credentials` → أجيب SHA-1 → أسجّله في Firebase Android app عبر Management API → جوجل ساين-إن يشتغل
- `EXPO_TOKEN` محفوظ في جلسة الشغل — **مش مكتوب في أي ملف** — المستخدم يقدر يمسحه من expo.dev لو حابب
- لو البناية نجحت: APK لينك تحميل مباشر من صفحة البناية → المستخدم يثبّته على جهازه
- ملاحظة: `development` profile محتاج `expo-dev-client` — استخدمنا `preview` (نفس نتيجة الإنتاج، أبسط)
- كمان: eas-cli مش متسطّب محلياً — npx بيحمّله كل مرة (بطيء ~15 دقيقة) — يستاهل `npm i -g eas-cli` أول جلسة

## ✅ دفعة 2026-11-22 — إصلاحات Expo Go + كشف سبب خطأ الباقات

## ✅ دفعة 2026-11-22 — إصلاحات Expo Go + كشف سبب خطأ الباقات

- **فونت عداد الملايين**: 18→15 + خانة أوسع (`minWidth:64`) + `paddingVertical:0`
- **سبب «خطأ الباقات» اتكشف**: `paymentsMode:'iap'` في app.json كان بيعرض زر «اشترك عبر Google Play» ميّت في Expo Go → Alert «المتجر غير متصل». دلوقتي في Expo Go بتظهر **واجهة الإيصال اليدوية** (كل `PAYMENTS_MODE==='iap'` للعرض اتبدلت بـ `IAP_AVAILABLE`)
- **استهلاك اليوم كان فاضي دايماً**: `token_usage_logs.timestamp` متخزّن **ISO string** وكان الاستعلام بيقارنه بـ Date → نوعين مختلفين = صفر نتيجة. اتصلح لـ `dayStart.toISOString()` في `admin/usage.tsx`
- **بوابات Expo Go اتشدّدت**: `GOOGLE_SIGNIN_ENABLED` + `IAP_AVAILABLE` بقوا يشترطوا `executionEnvironment != null` — لو الثوابت رجّعت undefined مش هيكراشوا على موديولات مفقودة
- تنبيه «يعمل على النسخة المثبتة» عند ضغط زر جوجل في Expo Go **متعمّد** — الدخول الحقيقي محتاج dev build

### 📌 بكره — النسخة المثبتة (APK) بدل Expo Go:

- المستخدم عايز APK حقيقي على جهازه — Expo Go مابيفتحش
- `eas.json` جاهز: `development` → `buildType:apk` + `preview` → `buildType:apk`
- `npx eas-cli` بيتحمّل لأول مرة (بطيء جداً على الجهاز — ٢٧.١١.٠)
- **الخطوة المملوكة للمستخدم**: حساب Expo — الأسهل توكن من `expo.dev/settings/access-tokens` → نبني بـ `EXPO_TOKEN` من غير login تفاعلي
- بعد الـ build: `eas credentials` → أجيب SHA-1 → أسجّله في Firebase عبر Management API → دخول جوجل يشتغل + IAP حقيقي

## ✅ دفعة 2026-11-21 — إزالة clamp الأيام المتبقية + نماذج Gemini اتنشرت

- **السيرفر منشور `mosahah-api-00013-krx`**: إعدادات النماذج (flash/pro/image) فعّالة على الهواء — قابلة للتحرير من الأدمن → إعدادات التسعير → بطاقة «🤖 نماذج Gemini»
- **الـ deploy الصحيح بقى `--env-vars-file .env.deploy.yaml`** (YAML) — `--set-env-file` في DEPLOY.md كانت صيغة غلط واتصلحت بالتحويل الآلي من .env.production
- **clamp تاريخ الانتهاء اتشال بالكامل (منشور `mosahah-api-00014-g2r`)**: كان بيقصّ `subscription_end_date` على `now + (30|365|5)` مع كل فتح لقائمة المستخدمين وبيكتب القصّ في Firestore — كان بيدمّر مدد التفعيل المخصصة (>30 يوم بدون حقل duration). الأيام المتبقية دلوقتي = `end_date − now` بس (النموذج القديم)
- **إصلاح ذاتي للمتضررين**: الـ JSON store احتفظ بالتواريخ الأصلية — عند الدمج لو JSON > Firestore في `subscription_end_date` بنرجّع الأبعد ونكتبه مرة واحدة
- التراكم محمي من المصدر: التجديد دايماً `now + duration` (approve + update-user isRenewal)

### 📌 بكره — طلبات المستخدم المعلقة:

1. **عداد التوكنز في الباقات**: فونت الأرقام أكبر من خانة العرض + **رسالة error لسه بتظهر** في صفحة الاشتراكات (محتاج نص الخطأ/سكرين شوت)
2. **استهلاك كل حساب ثابت على رقم ومش بيتغير**: يتفحص `tokens_used` في شاشة الأدمن — غالباً `remaining_tokens` بيتجمد لأن الخصم بيتحسب على `tokens_used` بس والعرض بيستخدم حقل تاني
3. **زر «المتابعة بحساب جوجل» بيظهر error**: في Expo Go ده متوقع (الموديول الأصلي مش موجود — المفروض تنبيه مش error — يتفحص نص الرسالة)
4. ✅ سؤال النموذج الغلط اتجاوب: صيغة غلط مش بتتحفظ (regex + «gemini» مطلوب) — نموذج مش موجود بيسقط لفلاش تلقائياً

## ✅ دفعة 2026-11-20 — نماذج Gemini بقت قابلة للتبديل من الأدمن

- `platform_config/pricing` بقى فيه `flash_model` / `pro_model` / `image_model` — الافتراضي: `gemini-3.8-flash` / `gemini-3.1-pro-preview` / `gemini-3.1-flash-image`
- helpers في server.ts: `cfgFlashModel()`/`cfgProModel()`/`cfgImageModel()` بتقرأ من نفس كاش التسعير (تحديث كل 60 ثانية + فور الحفظ) — **بدون** إعادة نشر أو تحديث تطبيق
- كل نقاط اختيار النموذج اتبدلت: التوليد العام (1582+)، تصحيح المقالات (3160+)، مسار fallback (1663/3193/6503)، تتبع الاستخدام (1234/3329)، توليد الصور/الأفاتار (3615)، تصحيح تسليمات الاختبار (6469)
- `/api/admin/pricing` قبل الحقول الثلاثة مع تحقق regex `^[a-z0-9][a-z0-9.\-_]{2,63}$` + لازم يحتوي «gemini»
- شاشة الأدمن `admin/pricing.tsx` فيها بطاقة «🤖 نماذج Gemini» بثلاثة حقول قابلة للتحرير + نفس التحقق قبل الإرسال
- المقارنات على `preferred_ai_model`/`ai_model` المخزنة اتسابت literals عمداً — دي كشف نية «pro» على قيم تاريخية مش اختيار نموذج
- **مطلوب**: `gcloud run deploy` عشان التعديل ينزل — الشغل محفوظ محلياً pending push

## ✅ دفعة 2026-11-20 — تسجيل الدخول بحساب جوجل

- زر «المتابعة بحساب Google» في شاشتي الدخول والتسجيل (divider «أو» + زر أبيض بحدود)
- `src/features/auth/googleAuth.ts`: تحميل كسول للمكتبة الأصلية → `GoogleSignin.signIn` → idToken → `signInWithCredential` → مستخدم جديد؟ → `register-profile` + `notify-registration` (idempotent — مش بيمسح اشتراكات)
- في Expo Go الزر بيعرض تنبيه «يعمل على النسخة المثبتة» — `GOOGLE_SIGNIN_ENABLED` بيشترط خروج من Expo Go + وجود webClientId

### ✅ الإعداد تم آلياً عبر Firebase Management API (من غير كونسول):

- تطبيق أندرويد اتسجّل في Firebase: `1:609470896445:android:30fc607fd73e2280460d54` — package `com.gergesnabil.mosahah`
- `webClientId` استُخرج من الـ config واتكتب في `mobile/.env`: `609470896445-nfc294qc24hulqrf3gf6rvoeflehtpii`
- **الباقي الوحيد**: SHA-1 بتاع keystore التوقيع — بينشئ Android OAuth client تلقائياً لما أضيفه عبر `POST androidApps/{appId}/sha` — الـ SHA-1 هيظهر من `eas credentials` بعد أول dev build (محتاج `eas login` بحساب Expo — آخر خطوة يدوية)

## ✅ دفعة 2026-11-19 — السيرفر اتنشر + الرفع تم

- **السيرفر منشور**: revision `mosahah-api-00012-f2f` — فيه `subscription_duration_days` (الأيام المتبقية للمدد المخصصة) + `setBillableOutputMultipliers` (المضاعفات بقت تحكم الخصم الحقيقي) — `/api/health` يرجع ok
- **GitHub مرفوع**: `b70488a` (عدّاد الملايين + إصلاحات الباقات) — الربط اتصلح يدوياً من المستخدم عبر device code
- **gcloud**: الـ SDK كان في `C:\Users\GERGE\AppData\Local\google-cloud-sdk` من غير `gcloud.cmd` — `install.bat --quiet` (مع `CLOUDSDK_PYTHON=...\Python312\python.exe`) كمّل التحديث 591→594 وولّد الـ shims وضاف bin للـ PATH — خد ~ساعة على الجهاز البطيء
- **Metro**: إقلاع اليوم = زومبي 8081 لازم يتقتل + `--clear` + CI=true + ~15 دقيقة بناء خريطة الملفات — بعد "Waiting on http://localhost:8081" الباندل الأول ~15-20 دقيقة كاش-أول مرة

## ✅ دفعة 2026-11-16

## ✅ دفعة 2026-11-16 (محلية — تحتاج deploy للسيرفر + إعادة بناء الباندل)

- **الأيام المتبقية**: «متبقي 0 يوم» بقت «اليوم الأخير» + `subscription_duration_days` بيتحفظ مع التفعيل اليدوي والـ clamp في السيرفر بيستخدمه بدل تخمين 30/365 — مش هيقصّ مدد 60/90/180 يوم تاني
- **شكل الباقات الجديد**: بطاقة لكل نظام (فلاش/برو) فيها «سعر المليون» من إعدادات الأدمن + **عدّاد ملايين** (+/− وحقل كتابة) + **سعر الدفع** المحسوب بخط كبير — في وضع IAP المقاسات بتتقيد بـ SKU الموجودة (1/2/3/5/10) مع تلميح للأحجام الأخرى؛ طلب الاشتراك اليدوي بيبعت `tokens_millions` + `custom_details` بالمبلغ
- **المضاعفات صارت فعّالة فعلاً**: `setBillableOutputMultipliers` في tokenAccounting — تغيير الأدمن للمضاعفات بقى يحكم **خصم المحفظة الحقيقي** مش بس العرض التجاري (الكاش بيتحدث كل 60 ثانية وفور الحفظ)
- **IAP أوعى في Expo Go**: `IAP_AVAILABLE` بقى يتأكد من `appOwnership !== 'expo'` كمان — خطأ console في الباقات كان من باندل قديم غالباً؛ لو لسه ظاهر صوّرلي نص الخطأ

## 🧪 تجربة بكرة:

1. الباقات → عدّاد الملايين يغيّر «سعر الدفع» مباشرة + يكتب أرقام باليد
2. الأدمن → تفعيل اشتراك 90 يوم → الأيام المتبقية تظهر صح (يحتاج deploy!)
3. التسعير → غيّر مضاعف فلاش لـ 4 → الخصم الحقيقي يتبعه بعد ≤ دقيقة (يحتاج deploy!)

## ✅ دفعة 2026-11-15 (server.ts اتعدّل — يحتاج deploy + tsc شغال)

- **إصلاح «تجريبي» للأدمن + 8313 توكن مجمّد**: `/api/user/profile` بقى يفرض `role:'admin'` + `subscription_status:'active'` للإيميل الإداري (زي admin/users) + يصفّر `tokens_used_today` لو `last_token_reset_date !== today` — وprofile.tsx يعرض «👑 مدير المنصة» + حماية العداد من جهة العميل
- **استهلاك حقيقي + تجاري في `/admin/usage`**: كل صف بقى فيه مدخلات/مخرجات + **حقيقي** (API الفعلي) + **تجاري مفوتر** (`prompt + candidates×5 فلاش / ×6 برو` = total_tokens في السجل) + التكلفة ج.م — الإجماليات بنفس الشكل
- **نشاط يومي في `/admin/students`**: بطاقة «📅 نشاط اليوم» (X طالب • Y اختبار) + شريط آخر 14 يوم — الضغط على يوم يفلتر الطلاب النشطين فيه (كل نتيجة `results` بتحفظ أيام الطالب في `exam_days`)
- **QR يتحمّل على الجهاز**: `expo-media-library` — «⬇ تحميل QR» بقى يحفظ في المعرض مباشرة (fallback لصفحة المشاركة لو الإذن اترفض)
- **السؤال يظهر كاملاً**: `MathText` كان WebView بارتفاع ثابت 40px يقصّ السؤال — بقى auto-height عبر `injectedJavaScript` + MutationObserver
- **تبديل اللغة عربي/إنجليزي**: `src/i18n` (LanguageProvider + قاموس ar/en + AsyncStorage) — متوصّل: التبويبات + البروفايل كامل + الدخول + لوحة المعلم — باقي الشاشات تترجم تدريجياً (التخطيط يفضل RTL في الحالتين)
- **عملات متعددة**: `platform_config/pricing` بقى فيه `currency` (ISO) + `currency_label` — شاشة التسعير فيها اختيار EGP/SAR/AED/KWD/... + رمز مخصص — شاشة الباقات تعرض العملة المختارة + **أسعار الأدمن المخصصة** (كانت plan_prices مش بتتطبق على الموبايل!)
- **تصميم unslop**: شلت التدرجات البنفسجية والتوهجات الملونة من الكروم — أزرار solid بلون واحد + ظلال محايدة + شعار دخول solid — اللون المركز بقى في «اللحظات» (شريط التوكنز + شارات الدرجات)

## 🧪 تجربة بكرة:

1. حسابي: «👑 مدير المنصة» + استهلاك اليوم = 0 (يحتاج deploy للسيرفر!)
2. مشاركة اختبار → «⬇ تحميل QR» → يتحفظ في المعرض مباشرة (أول مرة يطلب إذن الصور)
3. الأدمن → 📊 استهلاك: حقيقي + تجاري + تكلفة — 👥 سجلات: بطاقة نشاط اليوم + أيام
4. نتيجة طالب بسؤال طويل → النص يظهر كاملاً
5. البروفايل → 🌐 لغة التطبيق → English → التبويبات والبروفايل واللوحة بالإنجليزي
6. التسعير → عملة SAR مثلاً → الباقات تعرض ر.س

## ⚠️ ملاحظة تقنية مهمة:

**"المظهر الجديد مظهرش"** — Metro في وضع CI (`CI=true`) مش بيراقب الملفات، فكان بيقدّم bundle قديم محفوظ في الذاكرة. الحل: قتل العملية على 8081 + `npx expo start --clear` — لو لقيت الموبايل بيعرض شكل قديم تاني، اعمل نفس الحل (المشكلة موثقة في أوامر التشغيل تحت).

## 🧪 تجربة بكرة (المتبقية):

1. تأكد إن المظهر الجديد ظهر بالكامل (الشعار المتدرج + الأزرار المتوهجة + شريط التوكنز)
2. جرب منع الغش: سكرين شوت (ممنوع) + خروج من التطبيق أثناء الحل (⚠️ تحذير ×2، تسليم تلقائي ×3) + شارة الغش في النتائج
3. سلّم اختبار → 📄 تحميل PDF بإجاباتك وتصحيحك
4. ⚡ تفعيل مشترك (نظام/مدة/ملايين) + 🔔 إشعار للمعلمين (بانر فوق الاختبارات) + 👥 سجلات الطلاب + 📊 استهلاك اليوم
5. بعد التجربة: حساب Expo → `eas build -p android` → AAB → Play Console

## ✅ دفعة الترقية البصرية (commit e689633 — tsc نظيف ✅)

- **مظهر احترافي شامل**: أزرار متدرجة (LinearGradient) بظلال ملونة + انكماش عند الضغط • بطاقات بحدود شبه مخفية وزوايا xl • مدخلات بخلفية مميزة + focus بنفسجي • شريط تبويب مرتفع بظل • هيدر نظيف بدون ظل • شاشة دخول بشعار 📝 متدرج + بطاقات • لمعان على بطاقات الباقات والترقية • حالات فارغة بإيموجي داخل دوائر
- **مكتبة جديدة**: `expo-linear-gradient` (SDK 58 — مدمجة في Expo Go)

## 🧪 تجربة بكرة:

1. افتح التطبيق → شاشة الدخول الجديدة (الشعار المتدرج) — لو ظهر خطأ native module قولي
2. لوحة المعلم: شريط التوكنز + بانر الإشعارات + شكل الأزرار الجديد
3. افتح اختبار من رابط → جرب الخروج من التطبيق أثناء الحل (تحذير ⚠️ + تسليم عند الثالثة) + جرب سكرين شوت (ممنوع)
4. سلّم الاختبار → زر 📄 تحميل PDF بإجاباتك
5. النتائج: شارة ⚠️ غش لو فيه خروج مسجل

## ✅ دفعة 2026-11-13 مساءً (Cloud Run rev 00010-gzm — tsc نظيف ✅)

- **منع الغش أثناء الاختبار**: `expo-screen-capture` (FLAG_SECURE يمنع السكرين شوت) + عدّ خروج من التطبيق عبر AppState — تحذير للطالب ×1 و×2 وتسليم تلقائي عند الثالثة — العدادات (`left_app_count`/`screenshot_attempts`) بتحفظ في وثيقة النتيجة عبر السيرفر + شارة ⚠️ في قائمة النتائج للمعلم + عداد أحمر بجانب المؤقت
- **تحميل نتيجة الطالب PDF**: زر «تحميل الاختبار مع إجاباتي والتصحيح» في شاشة النهاية — تقرير RTL بكل سؤال + إجابة الطالب + درجته + ملاحظات + خطوات + الإجابة النموذجية (`printToFileAsync` → share، fallback لحوار الطباعة)
- **خط رصيد التوكنز أعلى لوحة المعلم**: المتبقي/الإجمالي من `custom_tokens_millions || subscription_type XM` + extra_tokens — أخضر/كهرماني/أحمر حسب الاستهلاك — `refreshProfile` عند كل تحميل
- **مراجعة أمان القواعد**: كل المجموعات محكومة (مالك/أدمن + تحقق حقول) — استثناءان مقصودان: `results create` بدون auth (طلاب الويب بدون حسابات + isValidResult) و `quizzes get` عام (روابط مشاركة الاختبار)

## ✅ دفعة 2026-11-13 (قواعد Firestore اتنشرت — tsc نظيف ✅)

- **إشعارات للمعلمين**: نوعان جديدان في مركز الإشعارات — «جميع المعلمين» (`teachers`) و«معلم معين شخصي» (`teacher_direct` — اختيار من أسماء المشتركين). قواعد Firestore اتوسّعت واتنشرت (`firebase deploy --only firestore:rules`)
- **بانر إشعارات المعلم في لوحة الاختبارات**: بطاقات كهرمانية أعلى القائمة مع ✕ إخفاء محفوظ في AsyncStorage — يظهر `teachers` للكل و`teacher_direct` لمَن يطابق اسمه/إيميله
- **إشعارات الطلاب في شاشة الاختبار**: `take/[id].tsx` — نفس فلترة الويب القديم (الكل/مرحلة الاختبار/مادته/اسم معلمه) فوق نموذج البيانات
- **إصلاح سجلات طلاب المنصة**: دمج `results` بقى دائماً (كان بيشتغل فقط لو `students` فاضية — يخفي طلاب المدرسين غير المتزامنين) + عدّ صحيح لعدد الاختبارات
- شاشة التعليمات: حذف قسم «كيف يُحسب استهلاك التوكنز» بطلب المستخدم

## ⚠️ خطوة واحدة متبقية أول ما ترجع:

1. Metro اتشغّل على `:8081` (CI mode) لتوليد مسارات الأنواع الجديدة في `.expo/types/router.d.ts` — تحقق إنه خلص ثم `npx tsc --noEmit` (الأخطاء الوحيدة كانت مسارات مش متولدة + `ops:{}` typing اتصلح + `surfaceAlt`→`primarySoft` اتصلح)
2. commit + push بعد ما يعدي tsc
3. جرب على الموبايل: ⚡ تفعيل / 🔔 إشعارات / 👥 سجلات / 📊 استهلاك / 📖 تعليمات

## ✅ دفعة 2026-11-12 (موبايل فقط — بدون deploy جديد)

- **⚡ تفعيل يدوي لأي حساب**: زر «تفعيل/تجديد» في بطاقة المستخدم → مودال اختيار النظام (⚡فلاش/👑برو) + المدة (30/90/180/365 يوم) + الملايين (1/2/3/5/10M) → `adminUpdateUser` بكل الحقول + السيرفر يصفّر الاستهلاك تلقائياً
- **🔔 مركز الإشعارات `/admin/notifications`**: عنوان + رسالة + استهداف (الكل/مرحلة/مادة/معلم) — قيم الاستهداف قائمة منسدلة من سجلات الطلاب + كتابة حرة — كتابة `notifications` في Firestore (نفس حقول الويب القديم: id/title/message/targetType/targetValue/sender_email/created_at) + عرض النشطة + حذف
- **👥 سجلات طلاب المنصة `/admin/students`**: تجميع مجموعة `students` + fallback لتجميع `results` (نفس النسخة القديمة) — بحث بالاسم/هاتف/سنتر + فلاتر منسدلة (مرحلة/مادة/معلم/سنتر)
- **📊 استهلاك اليوم `/admin/usage`**: استعلام `token_usage_logs` من بداية اليوم — تجميع لكل حساب: مدخلات/مخرجات/إجمالي + نوع النظام (فلاش/برو من listAdminUsers) + طبيعة العمليات (تصحيح مقالي/استخراج/توليد/OCR) + إجمالي المنصة
- **📖 تعليمات المدرس `/instructions`**: فلاش vs برو + انتهاء بعد 30 يوم + فقدان الرصيد عند الانتهاء/التجديد + طريقة حساب المدخلات/المخرجات + نصائح — زر في البروفايل
- **users.tsx**: أزرار الرأس بقت ملفوفة (📋 طلبات • 🔔 إشعارات • 👥 سجلات • 📊 استهلاك • ⚙️ تسعير) — البوابات بعد تحميل البيانات (غير مصرح لن يظهر زوراً)
- **profile.tsx**: بوابة الأدمن بقت `isAdminUser` (يشمل الإيميل الإداري) + زر 📖 التعليمات

## 🧪 تجربة على Expo Go (`exp://192.168.1.38:8081`):
1. أدمن → ⚡ تفعيل على حساب → اختار برو + 90 يوم + 3M → تأكد إن البطاقة اتحدّثت
2. أدمن → 🔔 إشعارات → ابعت إشعار تجريبي «جميع الطلاب» → تحقق إنه اتسجل
3. أدمن → 👥 سجلات / 📊 استهلاك → جرب الفلاتر والبحث
4. بروفايل → 📖 التعليمات → راجع المحتوى

## ✅ دفعة 2026-11-11 (منشورة — Cloud Run rev 00009-qwc — commit 6e96ca0)

- **إصلاح بوابات الأدمن**: pricing/requests كانت بتقفل بـ«غير مصرح» قبل وصول البروفايل — البوابة بقت بعد تحميل البيانات (نفس نمط users.tsx)
- **حساب الأدمن**: السيرفر بيفرض `role:'admin'` على الإيميل الإداري + شارة «مدير» بدل «تجريبي»
- **تطبيع تلقائي في /api/admin/users**: تاريخ انتهاء أي اشتراك يتعدى دورته يُقص (30/365/5 يوم) ويُحفظ — يصلّح تواريخ متراكمة قديمة (50/104 → ≤30)
- **استهلاك اليوم المجمّد**: `tokens_used_today` بيعرض 0 لما `last_token_reset_date` مش اليوم
- **الطلاب**: قائمة منسدلة «السنتر/المجموعة» (كل/سنتر/بدون) + بحث + واتساب + حذف

## 🧪 تجربة بكرة على Expo Go (Metro شغال `:8081` CI mode — اقفل التطبيق وافتحه):

1. أدمن المستخدمين → ⚙️ التسعير + 📋 طلبات الاشتراك (يفتحوا بدون «غير مصرح»)
2. حساب الأدمن يظهر «مدير 👑» + الأيام ≤30 + استهلاك اليوم=0 للخاملين
3. توليد AI (generate_quiz) / استخراج من صورة / تصحيح مقالي يظهر للطالب
4. QR تحميل / PDF نتائج / فلتر السناتر في الطلاب والنتائج
5. ترقية برو: بطاقة فارق السعر + إيصال → تظهر في طلبات الأدمن → تفعيل يحول لـ gemini_pro

## ✅ دفعة 2026-11-09 (منشورة — Cloud Run rev 00008-92t)

- **أيام الاشتراك**: التجديد `endDate = الآن + days` — لا ترحيل (حل مشكلة 107/53 يوم)
- **التسعير للأدمن**: `/admin/pricing` (مضاعف فلاش/برو = هامش الربح + سعر المليون + أسعار الباقات) → `POST /api/admin/pricing` يخزن `platform_config/pricing` — زر ⚙️ في رأس `/admin/users`
- **طلبات الاشتراك**: شاشة `/admin/requests` — طلبات pending مع صورة الإيصال (تكبير بالضغط) + اسم الباقة + زر ✅ تفعيل تلقائي → `/api/subscription-requests/approve` + 🗑 رفض → DELETE — زر 📋 في رأس `/admin/users`
- **ترقية فلاش→برو**: subscription.tsx — بطاقة ترقية تحسب فارق السعر على التوكنز المتبقية (50ج/مليون افتراضي) + إيصال → `plan:'upgrade_to_pro'` + `custom_details` JSON (متوافق مع قواعد Firestore — `billing_cycle:'monthly'` وحقول whitelisted فقط) — الموافقة تضبط `preferred_ai_model:'gemini_pro'`
- **دقة الرموز العلمية**: برومبت الاستخراج في AiGenerateSheet عزّز دقة الأرقام السفلية/العلوية/LaTeX/الحروف اليونانية/الوحدات + قاعدة موحدة في برومبتات التصحيح الثلاثة بالسيرفر: «لا صفر لإجابة جزئية + تقسيم الدرجة على الأجزاء + توضيح التقسيم في feedback/steps»
- **PDF**: fallback لـ `Print.printAsync` (حوار الطباعة → Save as PDF) عند فشل `printToFileAsync` + رسالة الخطأ الحقيقية
- **PDF/النتائج**: فلتر السنتر/المجموعة المنسدل كان موجوداً مسبقاً في results.tsx ✔
- **أدمن المستخدمين**: 👋 ترحيب + 💬 تواصل واتساب لكل مشترك
- **الطلاب**: بحث بالسنتر + 💬 واتساب + 🗑 حذف
- **AI «غير مصرح»**: `generate_quiz` بدل `quiz_generation` ✔
- **مقالي**: الطالب يشوف التصحيح المفصل (feedback/steps) ✔
- **QR**: زر ⬇ تحميل ✔
- **الباقات**: توكنز فقط + `paymentsMode:'iap'` لنسخة المتجر

## ⚠️ متبقي للدفعة

1. `npx tsc --noEmit` (جارٍ — الجهاز بطيء) + commit/push
2. **تجربة Expo Go**: Metro شغال على `:8081` وضع CI — جرب: توليد AI / تصحيح مقالي / QR تحميل / PDF / طلبات الأدمن / التسعير / الترقية
3. **subscription.tsx**: عرض أسعار `plan_prices` المخصصة من getPricing (حالياً يعرض ثوابت plans.ts — التسعير المخصص محفوظ في السيرفر فقط)
4. **IAP حقيقي**: منتجات Play Console + expo-in-app-purchases (development build)

## الحالة ✅ مكتمل ومرفوع سابقاً (main @ 2c92f2f — Cloud Run rev 00007-jm8)

- Backend على Cloud Run: `mosahah-api-609470896445.europe-west1.run.app` — `hasKey:true, serverAiReady:true`
- التجديد (موافقة/Stripe/يدوي) يصفّر الاستهلاك + extra_tokens
- تطبيق Expo كامل: auth + dashboard + محرر (مدة/انتهاء/أكواد/تفعيل) + مشاركة QR/واتساب + استخراج AI من ملف/صورة + بروفايل
- النتائج لكل اختبار عبر زر 📊 → `/results?quizId=` (CSV + PDF + واتساب باسم الدرس والمدرس)
- تبويب «الطلاب»: 🔑 كود ثابت لكل طالب + 📱 إرساله واتساب
- أدمن `/admin/users`: 3 تبويبات + استهلاك توكنز + أيام متبقية + تعليق/تصفير/توكنز/حذف شامل

## متبقي ⏳ للنشر

1. حساب Expo (expo.dev/signup — مجاني) مطلوب لـ tunnel + EAS build
2. `eas build -p android --profile production` → AAB → Play Console ($25)
3. IAP: منتجات اشتراك في Play Console + expo-in-app-purchases (development build)

## أوامر سريعة

- تشغيل dev server: `cd mobile && CI=true npx expo start --port 8081` (وضع CI لأن watch mode بيفشل)
- نشر السيرفر: `"$LOCALAPPDATA/Google/Cloud SDK/google-cloud-sdk/bin/gcloud.cmd" run deploy mosahah-api --source . --region europe-west1 --project gen-lang-client-0552360485`
- مشكلة Metro 500: امسح `.expo/cache` + `node_modules/.cache` + تأكد مفيش node قديم على 8081
- مشكلة "التحديث مش بيظهر على الموبايل": وضع CI مبيعملش watch — اقتل العملية على 8081 وشغّل `npx expo start --port 8081 --clear` (CI=true) ثم افتح التطبيق من جديد

## استئناف — 14 نوفمبر (اختبار الحمل + IAP + إصلاح Metro)

### ✅ تم اليوم
- اختبار حمل Locust + k6 على السيرفر المباشر — 0.17% فشل فقط، p95=2.2s (قفزات cold start في Cloud Run — لو عايز ثبات كامل فعّل min-instances=1)
- `test/load/k6-quiz.js` + `test/load/locustfile.py` جاهزين لإعادة التشغيل
- تدفق Google Play Billing كامل (زر بالسعر المحلي → شراء → تحقق `/api/iap/android/verify` → تفعيل)
- صفحة `/privacy` على السيرفر لمطلوب Play Console
- تبديل اللغة عربي/إنجليزي + حفظ QR في المعرض + عرض السؤال كاملاً + unslop design pass
- إصلاحات الأدمن: خطة/حالة طبيعية، استهلاك حقيقي+تجاري، نشاط الطلاب اليومي، اختيار عملة

### ⚠️ تشغيل Metro على هذا الجهاز
- **لازم `CI=true`** — الواتشر بيعلّق بدون watchman: `CI=true npx expo start --host lan`
- **مافيش live reload** — أي تعديل = إعادة تشغيل Metro
- أول بناء ~20 دقيقة (الجهاز بطيء + Defender) — بعدها متكاش وفوري
- العنوان: `exp://192.168.1.38:8081`
- تحسين اختياري: إضافة `C:\devin` لاستثناءات Windows Defender

### ⏭️ بكرة
1. `eas build --profile development` عشان تجربة IAP الحقيقية (مش شغال في Expo Go)
2. إنشاء منتجات الاشتراك في Play Console بنفس الـ product IDs في `lib/plans.ts`
3. تفعيل Google Play Developer API لحساب الخدمة (لتحقق الشراء في السيرفر)
4. AAB production → رفع على Play Console + رابط `/privacy` في Data safety

## استئناف — 15 نوفمبر (مجموعات المعلم + مرفقات السؤال + إصلاح IAP + هوية الحبر والورق)

### ✅ تم وحُفظ في 638c821
- 🏫 مجموعات المعلم: محرر في البروفايل → الطالب يختار مجموعته قبل الاختبار → يُحفظ كـ center_name → فلتر النتائج الجاهز يشتغل عليه تلقائياً
- 📷🎤 مرفقات السؤال: صورة أو مقطع صوتي قصير لكل سؤال من محرر الأسئلة اليدوي — تظهر للطالب داخل الاختبار (مشغّل expo-audio)، ونص السؤال اختياري لو فيه صورة
- 🔧 إصلاح console error في شاشة الباقات: useIAP انتقل خلف PlayBillingBridge لا يعمل إلا خارج Expo Go (executionEnvironment !== 'storeClient') + finishTransaction محفوظ
- 🎨 هوية «الحبر والورق»: خلفية ورق دافئة #f5f2ea + كحلي حبر #16405b + أحمر قلم التصحيح #b91c1c للدرجات + حذف آخر توهج ملوّن

### ❌ عالق — يحتاج المستخدم
- **نشر السيرفر**: تعديلات server.ts (حفظ groups + preferred_ai_model التي كانت تُسقط صامتاً + إرسال teacher_groups للطلاب) غير منشورة — جلسة gcloud منتهية. المستخدم يشغّل `gcloud auth login` ثم أعيد: `gcloud run deploy mosahah-api --source . --region europe-west1 --allow-unauthenticated --port 8080 --memory 1Gi --timeout 300 --env-vars-file .env.production.yaml`
- ملاحظة: `--env-vars-file` هو الصحيح لإصدار gcloud ده (مش --set-env-file)
- gcloud على الجهاز: `C:\Users\GERGE\AppData\Local\Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd` — يعمل من PowerShell مش git-bash

### ⚠️ حالة Metro
- شغّلته بـ `CI=true npx expo start --host lan` — كان لسه بيبني file map وقت الحفظ. لو مقفول بكرة: نفس الأمر، استنى ~5 دقايق لـ status=200، وأول bundle ~15-20 دقيقة
- العنوان: `exp://192.168.1.38:8081`

### ⏭️ بكرة
1. `gcloud auth login` (المستخدم) → إعادة نشر السيرفر → تجربة المجموعات end-to-end
2. تجربة مرفقات السؤال + الثيم الجديد على الموبايل
3. `eas build --profile development` لتجربة IAP الحقيقي
4. منتجات اشتراك Play Console + Play Developer API لحساب الخدمة

## استئناف — 16 نوفمبر (نشر السيرفر + توحيد مضاعف برو)

### ✅ تم
- نشر السيرفر `mosahah-api-00011-hll` — فيه groups + preferred_ai_model + teacher_groups
- توحيد مضاعف برو على ×6 (الخصم الفعلي كان ×6 والعرض التجاري ×7) — `1a1208b`
- الباندل اتبنى ومتكاش — التطبيق يفتح على `exp://192.168.1.38:8081`

### ⚠️ عالق عند المستخدم
- Expo Go مش بيفتح على موبايله — Metro + الباندل سليمين من الجهاز. تشخيص معلّق على: افتح `http://192.168.1.38:8081` من متصفح الموبايل (لو فتح = Expo Go نفسه؛ لو لأ = مشكلة شبكة/VPN/جدار حماية)

### ⏭️ المتبقي للنشر على Google Play
1. حل مشكلة اتصال Expo Go وتجربة المزايا الجديدة (مجموعات/مرفقات/ثيم)
2. `eas build --profile development` — نسخة تطوير لتجربة IAP الحقيقي (eas-cli بينزّل: `npx eas-cli whoami` للتحقق من تسجيل الدخول بحساب Expo)
3. منتجات الاشتراك في Play Console بنفس IDs في `mobile/src/lib/plans.ts`
4. تفعيل Google Play Developer API لحساب الخدمة (تحقق `/api/iap/android/verify`)
5. `eas build --profile production` → AAB → Play Console + Data safety + رابط `/privacy`
6. إعادة نشر السيرفر مرة أخيرة (تعديل المضاعف ×6 لسه مش منشور — تأثيره على الافتراضي فقط)

### ملاحظات تقنية
- gcloud يشتغل من PowerShell فقط: `& "C:\Users\GERGE\AppData\Local\Google\Cloud SDK\google-cloud-sdk\bin\gcloud.cmd" run deploy mosahah-api --source . --region europe-west1 --allow-unauthenticated --port 8080 --memory 1Gi --timeout 300 --env-vars-file .env.production.yaml --quiet`
- Metro: `CI=true npx expo start --host lan` (إجباري — الواتشر معلّق بدون watchman)
- npm audit: 11 ثغرات (7 متوسطة/4 عالية) معلّقة — مراجعة يدوية مش force-fix

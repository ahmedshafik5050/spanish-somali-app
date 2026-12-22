# راشد review fixes — هلا إسباني v2 (2026-12-22)

Ahmed instructed: accept راشد's notes and implement them. No P0 was found.

## P1
- **P1-1 Boot repair unregistered ALL service workers on the origin — FIXED.**
  Boot-repair now unregisters only the registration whose scope equals
  `new URL("./", location.href).href` (this app's own scope), so كلامنا's
  worker on the same origin is untouched. Test added.
- **P1-2 Import backup/success not guaranteed — FIXED.** Backup write is
  verified by reading it back; if it fails, the user is asked before
  continuing without a backup (cancel leaves progress untouched).
  `saveProgress()` result is checked: permanent success is claimed only
  when actually persisted to localStorage; session-only saving is stated
  as temporary; total save failure warns and asks for an export. Tests
  added for backup-failure (cancel + continue) and save-failure/session.
- **P1-3 Audio rights/source unresolved — NOT FIXED (open launch gate).**
  es-001–050 AI-generated, generator/terms unknown; es-051–110
  source/licence unknown; dialect undocumented. Cannot be resolved by
  code; no sources invented. AUDIO-SOURCES.md now states the gate at the
  top; in-app honest labelling kept. Ahmed must document generator/source
  + terms or replace clips before a wide public launch.
- **P1-4 `_headers` only applies on Cloudflare Pages — IN PROGRESS (external).**
  `hala/_headers` exists and is correct (CSP, nosniff, referrer,
  permissions, frame denial, no-cache for shell/sw/manifest). It takes
  effect on the Cloudflare Pages project `hala-espani.pages.dev` being
  created separately; GitHub Pages ignores it. Final header verification
  happens after that deploy.

## P2
- **P2-1 Withdraw microphone consent — FIXED.** Settings shows
  «سحب موافقة الميكروفون» when consent is on; tapping sets
  `micConsent=false`, aborts any active recognition/session state, and
  the next use asks again. Test added.
- **P2-2 `lang="es" dir="ltr"` on home Spanish text — FIXED** in
  `trackCardHTML()` (track name + sample word). Test added.
- **P2-3 prefers-reduced-motion — FIXED.** Expanded beyond `.card-flip`
  to all non-essential transitions/animations + smooth scrolling.
- **P2-4 Single APP_URL — FIXED.** One `APP_URL` constant
  (`https://hala-espani.pages.dev/`) used by certificate text, certificate
  share, and the share button. Test added.
- **P2-5 Version bump discipline — FIXED.** Bumped to `hala-app-v2` in
  both `index.html` (APP_SW_CACHE) and `sw.js` (APP_CACHE); test asserts
  they match. (One older update-flow test was moved from v2→v3 as the
  "newer" fixture, since v2 is now current.)

## Tests
40/40 pass (`node --test tests/baseline.test.mjs`), up from 36.

## Remaining open gates
1. Audio rights/source/dialect documentation or clip replacement (P1-3).
2. Native-speaker review of Spanish content/pronunciation guides.
3. Ahmed's on-device test (install, audio, mic, update from v1).
4. Cloudflare `hala-espani.pages.dev` deploy + live header verification.

## v5 — راشد v4 review (2026-12-22)
- P1-1 phone: «Mi número empieza por cero diez» + fictional full-number dictation digit-by-digit (es-25). ✅
- P1-2 calendar: es-25 الأرقام والرزنامة — 7 weekdays, 12 months, dates, clock (en punto/y cuarto/y media/menos cuarto), birthday. ✅
- P1-3 numbers: 40/60/70/80/90, hundreds, applied age/phone/price. ✅
- P1-4 personal info: es-24 alphabet + spelling, profession, address, email, birthdate, marital status, form. ✅
- P1-5 performance gate: «فحص A1 النهائي (أداء)» section — oral intro (mic), new questions, free writing 4–5 sentences + model, personal form, notice/menu reading MCQ, new listening recording MCQ; honest labelling (not CEFR, mic assistive). ✅
- P1-6 dialect: Castilian model adopted; vosotros vs ustedes grammar; noted in app + AUDIO-SOURCES.md. ✅
- P2: zapatos plural translation; أدوات الملكية والإشارة + nuestro/vuestro agreement; mucho/poco forms; weather unit es-26 (hacer/estar); usted polite forms + tú counterparts; los probadores/talla mediana pre-taught; la estación de metro. ✅
- New units es-24..es-29 (alphabet/personal data, numbers/calendar, weather/city, pretérito perfecto intro, messages/reading, performance review): 29 lessons/290 cards, gTTS audio es-231..290 labelled AI-generated.
- Open gates: es-001–110 audio rights/source, native-speaker review, Ahmed device test.

## v6 — راشد final v5 review (2026-12-22)
- P1-1 numbers 0–100: formation pattern explained in es-25 tip (cero/nueve/once–quince/dieciséis–19, veintiuno–veintinueve one word, treinta y uno / cuarenta y cinco with y) + interactive random-number drill in lesson es-25 (hear via browser voice, write digits/Spanish, applied price + phone dictation prompt). ✅
- P1-2 A1 speaking: free-speech mic (continuous transcription, no fixed-sentence comparison), transcript shown, labelled approximate/not pronunciation grading; 3 new-phrasing questions added (¿De dónde eres? / ¿Qué te gusta hacer en tu tiempo libre? / ¿Con quién vives?). ✅
- P1-3 audio rights: per-group status documented honestly in AUDIO-SOURCES.md (001–050 generator/terms undocumented; 051–110 source undocumented; 111–290 gTTS, redistribution terms not proven). No licence invented; public-launch gate remains open. ✅ (documentation)
- P2: listening label «قراءة جديدة مولّدة من المتصفح»; findVoiceFor prefers es-ES + one-time other-region warning toast; phone dictation «Mi número es: seis, uno…» (audio es-250 regenerated gTTS); ustedes formal-plural-in-Spain vs vosotros informal note (grammar + dialect strings AR/EN); doscientas personas explanation (personas grammatically feminine); unified term «الماضي المركب القريب (pretérito perfecto)»; nací → «Mi fecha de nacimiento es…» (audio es-237 regenerated gTTS); README 29/290 + AUDIO-SOURCES index 290 + audit date 2026-12-22. ✅
- Totals unchanged: 29 lessons/290 cards, 14 dialogues, 14 grammar, 8 situations.
- Open gates: audio redistribution rights (all groups), native Castilian teacher review, Ahmed device test.

## v8 — grammar & verb conjugation expansion (2026-12-22, Ahmed step 1 of 4)
- New «القواعد وتصريف الأفعال» section: present-tense tables for 35 verbs
  (regular -ar/-er/-ir models, stem-changing e→ie/o→ue/e→i, 13 irregulars,
  reflexive, gustar/encantar/doler, haber for pretérito perfecto) with
  Castilian vosotros, Arabic/English meanings and example sentences.
- Interactive trainer: group filter, MCQ / type-the-form / fill-the-blank
  (20 curated sentences), instant correction with explanation, session
  score/streak, saved progress under progress.verbs (validator + import
  merge; existing progress keys untouched).
- Grammar topics 14→17: prepositions a/de/en/con/para/por, object pronouns
  me/te/lo/la/le, comparisons más…que/mejor/el más…; grammar quiz 24→30.
  Arabic + English throughout.
- Audio: verb examples use browser speech synthesis (es-ES preferred),
  labelled generated in-app; no new recorded clips, so AUDIO-SOURCES
  per-clip index unchanged.
- Tests 44/44. Open gates unchanged: audio redistribution rights, native
  Castilian teacher review, Ahmed device test. Steps 2–4 (dialogues/
  listening, speaking/writing/reading/cumulative tests, vocabulary) pending.

## v9 — dialogues & listening expansion (2026-12-22, Ahmed step 2 of 4)
- 10 new A1 dialogues (24 total, 6 lines each, Arabic + English, Arabic
  pronunciation guide): pharmacy, hotel check-in, market, train station,
  phoning for an appointment, introducing family/friends, weather small
  talk, at work, Spanish class, birthday invitation. No duplicates of the
  existing 14 (restaurant/doctor/bank/neighbour/introductions/hobbies/
  clothes/directions/weekend plans/phone meetup/registration/shopping+
  weather/experiences/restaurant menu).
- New «الحوارات والاستماع» section (mode listenlab): 18 listening
  comprehension items (MCQ / true-false / fill-the-missing-word) heard via
  browser speech synthesis (es-ES preferred, labelled generated, slow
  0.75x via existing listen buttons) + 12-sentence dictation with instant
  correction and an accent-tolerant option (a-acute = a; n-tilde kept
  distinct). Session score/streak; saved progress under progress.listening
  (validator + import merge like progress.verbs; existing keys untouched).
- Dialogue practice: line-by-line shadowing per dialogue (hear, repeat,
  mic check assistive, prev/next) and typed role-play reply with instant
  correction + reveal, alongside the existing MCQ role-play.
- Audio: no new recorded clips; dialogue/listening/dictation audio is
  browser-generated speech, labelled in-app and in AUDIO-SOURCES.md.
  Per-clip index unchanged (290).
- Tests 45/45. Open gates unchanged: audio redistribution rights, native
  Castilian teacher review, Ahmed device test. Steps 3-4 (speaking/
  writing/reading/cumulative tests, vocabulary expansion) pending.

## v10 — speaking, writing, reading & cumulative tests (2026-12-22, Ahmed step 3 of 4)
- New «الكلام والكتابة والقراءة» section (mode skills) with four tabs.
  Speaking: 10 prompt cards (yourself, family, routine, hobbies, city,
  weekend plans, weather, room/home, friend, yesterday) with guiding
  questions, phrase bank with listen buttons, free-speech mic transcription
  (assistive, not pronunciation grading) and self-check lists.
  Writing: 8 guided tasks (introduction, message, postcard, appointment
  email, day, family, city, birthday invitation) with sentence starters,
  tap-to-insert word bank, live word/sentence counter, model answer and
  self-check; plus 12 sentence-building (word-order) drills.
  Reading: 10 short A1 texts (notice, menu, timetable, message, email,
  postcard, person, city, day, weather forecast) with glossary, browser
  read-aloud and 3 comprehension questions each (MCQ/true-false).
  Cumulative test: 20 mixed questions (5 vocabulary, 4 grammar, 4 verb
  conjugation, 4 listening, 3 reading), score + wrong-answer review with
  explanations, best/last score saved.
- Progress: progress.skills (speaking/writing done, reading best per text)
  and progress.exam (attempts/best/last/total) with validator + import
  merge like verbs/listening; existing keys untouched. History restore now
  also covers verbs/listenlab/a1check/skills modes.
- Audio: no new recorded clips; phrase-bank and reading read-aloud use
  browser speech synthesis (es-ES preferred), labelled generated in-app
  and in AUDIO-SOURCES.md. Per-clip index unchanged (290).
- Tests 46/46. Open gates unchanged: audio redistribution rights, native
  Castilian teacher review, Ahmed device test (skills mic/exam). Step 4
  (vocabulary expansion to A1) pending.

## v11 — vocabulary expansion to full A1 (2026-12-22, Ahmed step 4 of 4)
- 12 new vocabulary lessons es-30–es-41 (+120 cards → 41 lessons/410
  cards, 205 quiz questions): colours & shapes, body & health, clothes,
  home & furniture, food & drink, animals & nature, school & office,
  professions, transport & city places, feelings & personality, time &
  frequency adverbs, question words/connectors/order. Each lesson: 8
  vocab + 2 phrases, Arabic + English, pronunciation guide, 5 quiz
  questions. Audited against existing 290 cards — no duplicate headwords.
- Audio es-291–es-410 generated 2026-12-22 with Google Translate TTS
  (gTTS, lang="es"), packs audio/es-30.json–es-41.json for offline use,
  labelled AI-generated in app + AUDIO-SOURCES.md; redistribution terms
  still not proven (open launch gate).
- Cumulative exam/daily/SRS draw from allCards(), so new cards join the
  pools automatically; existing progress keys untouched.
- Tests updated for new totals + v11 content test. Open gates unchanged:
  audio redistribution rights, native Castilian teacher review, Ahmed
  device test.

## v12 — Rashid v11 review fixes (2026-12-22)
- P1 gustar-type trainer: gustar/encantar/doler no longer drilled as
  subject conjugation. Trainer + cumulative exam now drill indirect
  pronouns (me/te/le/nos/os/les) and gusta/gustan-type agreement with
  the thing liked; tables label rows by indirect pronoun with an
  agreement note.
- P1 listening: «Yo preparo la cena» → «Sara prepara la cena» (answerable
  from audio); audited all 18 items and neutralised gendered prompts.
- P1 free-speech mic is now a start/stop toggle: second press calls
  stop() instead of starting a new session, with visible recording
  state (⏹️, red pulsing button, aria-pressed).
- P1 role-play: explicit learnerSpeaker on all 24 dialogues (أنت/أحمد/
  عمر/كريم/سارة as appropriate) + isLearnerLine(); no dialogue shows 0/0.
- P1 pretérito perfecto with ayer removed everywhere (speaking topic,
  postcard starter/model, sentence building, reading postcard): context
  changed to Hoy/Esta semana keeping the perfect tense.
- P1 audio rights: documentation unchanged and honest; no licences
  invented — redistribution gate remains open.
- P2: rd-notice Biblioteca «Abierta/Cerrada» (also A1-check clinic);
  listening true/false statements no longer repeat the audio (meeting
  at three / sunny winter = false); neutral «الشخص منين وعايش فين؟»;
  phone models use «empieza por…» or a full clearly-fictional number;
  dictation exact correction is now the default, accent tolerance is
  opt-in and labelled «تجاهل علامات النبر».
- Version hala-app-v12 (index + sw matching); tests 48/48 (new v12 test).
  Open gates unchanged: audio redistribution rights, native Castilian
  teacher review, Ahmed device test (mic toggle especially).

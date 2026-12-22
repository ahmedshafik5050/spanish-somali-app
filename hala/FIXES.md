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

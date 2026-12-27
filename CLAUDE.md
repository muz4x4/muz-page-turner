# Muz Page Turner

Offline sheet music app used live on stage: iPad first, iPhone for reading. Plain HTML, CSS and JavaScript modules, no build step, hosted on GitHub Pages from `main`. A merge to `main` is a release.

## Commands
- Syntax check: `for f in js/*.js; do node --check "$f"; done`
- After changing `js/help.js` or `js/helpshots.js`: `node tools/build-help.mjs` (rewrites HELP.md)
- Last step before every commit: `node tools/build-sw.mjs`. Skip it and installed iPads never get the update.
- Tests: `cd tests && npm install && npx playwright install chromium webkit && npx playwright test`. They run the real app in Chrome and Safari engines, with a pretend Google Drive.
- Small or big test: `node tools/pick-tests.mjs` says which one a change gets, and why. GitHub does the same on every pull request.
  - Small, for a minor release: the core tests (every screen opens, pedal, no internet, updates, saving, backups) plus the areas touched.
  - Big, for a major release: every test. It is a major release when it touches anything that could lose songs, edits or backups, or stop the app opening or updating, or a file the picker does not know. Put "[big test]" in a pull request's title to ask for it.
  - Before pushing, run only the tests for what you touched, in Chrome. Don't run every test locally as well: GitHub does that.
  - A new file in `js/` or a new test goes in the lists in `tools/pick-tests.mjs`. Never move a file out of the `BIG` list without asking Muz.
- Every merge to `main` gets the big test by itself, beside publishing. If it fails, an issue opens on GitHub: fix that before the next release.
- Every bug fix or new feature that touches songs, backups, Drive, chords or the pedal gets a test. Never weaken or delete a test to make it pass: tell Muz why it fails.
- When the backup format changes, add a new example file in `tests/fixtures/` and keep the old ones. Use made-up songs only.
- Tests can't cover the real pedal, a real Google sign-in or iPad quirks. Say what still needs checking on Muz's iPad.
- When `playwright` changes in `tests/package.json`, change the image version in `.github/workflows/tests.yml` to match.

## Every release
1. Bump `APP_VERSION` in `js/app.js`.
2. Update `js/help.js` if anything the user sees has changed.
3. Run the commands above.
4. Put small changes that are ready together in one release. If something breaks and the cause is not clear, release them one at a time.
5. Work on a branch and open a pull request titled `vX.Y.Z: what changed`. Muz merges it once the Tests check is green.

A change only to tests, tools or these notes needs no version bump.

## Rules that protect real data
- The band's folder is a shared Google Drive folder that each device chooses. Never change, move or delete anything in it. Never write the band's name in this repo: the app says "your band".
- Every Drive write in `js/drive.js` must pass the `ownWrite()` guard. Never bypass or loosen it.
- Do not add Google permissions (scopes) without asking Muz.
- Songs, notes and setlists exist only on the device and in backups. Changes to stored data must keep old data and old backup files loading.
- This repo is public. Never commit songs, sheet music, PDFs, backups, tokens or band members' details. No private person's name goes in the app, code, help, commits or pull requests. Recording artists' names are fine.

## Gotchas
- Never rename this repo again (it moved from `irig-bluetooth-pageturner` in December 2026). A rename changes the app's web address, and songs in Home Screen copies do not move with it.
- `sw-files.js`, `HELP.md` and the first line of `sw.js` are generated. Do not edit them by hand.
- Playing must work with no internet. Only the band's folder, YouTube and Drive backup may need it. Keep libraries in `vendor/`, never load them from a CDN.
- Pedal presses arrive as keyboard keys and must turn the page even while a text box is selected. The one exception is Edit Song: while typing in the banner or a text box, arrows move the cursor (Muz, v1.80.4).
- All of Muz's apps share the `muz4x4.github.io` browser storage. Keep the `mpt` prefix on keys and caches, and never clear storage you did not create.

## Working with Muz
- Australian English. Short, direct answers with numbered points.
- Say plainly when something is untested or a bad idea.

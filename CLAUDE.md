# Muz Page Turner

Offline sheet music app used live on stage: iPad first, iPhone for reading. Plain HTML, CSS and JavaScript modules, no build step, hosted on GitHub Pages from `main`. A merge to `main` is a release.

## Commands
- Syntax check: `for f in js/*.js; do node --check "$f"; done`
- After changing `js/help.js` or `js/helpshots.js`: `node tools/build-help.mjs` (rewrites HELP.md)
- Last step before every commit: `node tools/build-sw.mjs`. Skip it and installed iPads never get the update.
- There are no automated tests yet. Say what you checked and what still needs a real iPad or the pedal.

## Every release
1. Bump `APP_VERSION` in `js/app.js`.
2. Update `js/help.js` if anything the user sees has changed.
3. Run the commands above.
4. Work on a branch and open a pull request titled `vX.Y.Z: what changed`. Muz merges it.

## Rules that protect real data
- The Pints is a shared band folder on Google Drive. Never change, move or delete anything in it.
- Every Drive write in `js/drive.js` must pass the `ownWrite()` guard. Never bypass or loosen it.
- Do not add Google permissions (scopes) without asking Muz.
- Songs, notes and setlists exist only on the device and in backups. Changes to stored data must keep old data and old backup files loading.
- This repo is public. Never commit songs, sheet music, PDFs, backups, tokens or band members' details.

## Gotchas
- `sw-files.js`, `HELP.md` and the first line of `sw.js` are generated. Do not edit them by hand.
- Playing must work with no internet. Only The Pints, YouTube and Drive backup may need it. Keep libraries in `vendor/`, never load them from a CDN.
- Pedal presses arrive as keyboard keys and must turn the page even while a text box is selected.
- All of Muz's apps share the `muz4x4.github.io` browser storage. Keep the `mpt` prefix on keys and caches, and never clear storage you did not create.

## Working with Muz
- Australian English. Short, direct answers with numbered points.
- Say plainly when something is untested or a bad idea.

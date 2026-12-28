# Muz Page Turner

An offline page turner for the iRig BlueTurn pedal, made for iPad (portrait first, landscape works too). iPhone works for reading.

**Open it:** https://muz4x4.github.io/muz-page-turner/

## Install on the iPad

1. Open the link above in **Safari**.
2. Tap **Share**, then **Add to Home Screen**, then **Add**.
3. Always open the app from the Home Screen icon. Songs added in a Safari tab are stored separately from the Home Screen app.

Once installed it works with no internet. Songs, notes and setlists are stored on the iPad.

Full help: [HELP.md](HELP.md) (also in the app under **Help**).

## What it does

- **Library**: every song, sorted A–Z. Tap a name to correct it. Search by name.
- **Edit Song**: a coloured banner at the top of the page (intro, count-in, tuning), finger or Apple Pencil drawing (draw, erase, undo), and text boxes you can type into and drag anywhere. Text boxes have no background so the music stays visible (an optional thin white outline keeps text readable over notes). Notes are saved as a layer over the original PDF.
- **Setlists**: drag songs in from the library and drag to reorder (or use + and the arrows).
- **Play**: full screen. Pedal right = next, left = back. At the end of a song, next goes to the next song.
  - Portrait shows the whole page.
  - Landscape shows the page at full width: top half, then bottom half, then the next page.
  - If the pedal fails: tap the right two-thirds of the screen (or swipe left) for next, tap the left third (or swipe right) for back, or use the Back / Next buttons.
  - Blue edge bars show more pages ahead or behind; an amber NEXT SONG tag shows on the last page.
- **Gigs**: each gig (venue and date) has its own sets and Run Sheet, copied from the protected base gig "Basic Set".
- **Run Sheet**: one floating, movable, zoomable sheet per gig, picked from the Play Lists folder in your band's Google Drive folder.
- **YouTube**: one link per song, played in a floating window with back 1/2/3/5/10 s, Start and speed buttons (needs internet).
- **YouTube practice songs**: add a video or a whole playlist as songs with no PDF; Play shows the video full screen with a tap-to-jump song list, skip, auto-play next and per-song speed. Optional Practice tag on gigs.
- **Share with band**: a share file with only the gigs you pick (practice material left out by default); bandmates use "Import shared setup", which merges without wiping their own songs.
- **Song filters**: All / Sheets / YouTube only / Sheets + YouTube / Sheets, no YouTube chips with counts in the Library and Setlists lists.
- **Library tools**: playlist tick list before import, adjustable name column width (remembered per orientation), Select mode to delete several songs.
- **Copy, move or merge sets**: "Copy to gig…", "Move to gig…" and "Merge into…" (with Undo) under each set.
- **Set picker tiles**: 5 most-used sets always visible, "All sets…" grid with search and sort (Setlists and Play).
- **YouTube player**: per-song "Set start" mark, Previous / Next song buttons (Play and floating window), resizable song list beside the video.
- **Key and transpose**: the key is guessed from the chords (chord lines, bar lines, strum lines, inline [A] chords) and can be transposed; new chord names are painted over the originals.
- **Pedal**: the BlueTurn is a Bluetooth keyboard. Pedal keys are caught before anything else, so they turn the page even while a text box is selected. Default keys: Right / Down / Page Down / Space = next, Left / Up / Page Up = back. **Learn key** sets any other key.
- **Import**: PDFs from the Files app now. Search and convert `.docx` songs from your band's shared Google Drive folder, which you choose once on each device.
- **Backup**: save a backup file to the iPad, or back up to your own Google Drive (after setup). Drive backup also saves each song as a PDF with the notes drawn in.

## Your band's folder is read-only

The app never changes anything in your band's folder. To convert a `.docx`, it copies the file into a temporary Google Doc in a folder called *Muz Page Turner* in your **own** Drive, exports that as PDF, and deletes the temporary copy. All write calls go through one guard (`ownWrite` in `js/drive.js`) that refuses any target the app didn't create in your own Drive.

## At gigs

- Run the app full screen (not in Split View or Slide Over): iPadOS only sends pedal presses to the app in front.
- Settings › Display & Brightness › Auto-Lock › Never (the app also asks the screen to stay on).
- Optional: Settings › Accessibility › Guided Access locks the iPad to this app.

## For developers

Plain HTML, CSS and JavaScript modules, no build step. PDF rendering by [PDF.js](https://mozilla.github.io/pdf.js/) and PDF export by [pdf-lib](https://pdf-lib.js.org/), both vendored in `vendor/` with their licences.

After changing any file, run `node tools/build-sw.mjs` to refresh the offline file list (`sw-files.js`) so installed copies pick up the update.

Google setup (once): create a Google Cloud project, enable the Google Drive API, set up the OAuth consent screen (Testing, add your own account as a test user), and create an OAuth client ID of type *Web application* with the app's address as an authorised JavaScript origin and as an authorised redirect URI. Paste the client ID into Settings › Google Drive.

© 2026 Muz. All rights reserved. Provided as is, with no warranty. See the [terms](https://muz4x4.github.io/muz-apps/terms.html). PDF.js and pdf-lib keep their own licences.

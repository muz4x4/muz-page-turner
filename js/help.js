// Help text, shown in the app (Help button) and written to HELP.md by tools/build-help.mjs.
// Plain data only, so it works offline and in Node.
export const HELP = [
  { title: 'Install and open', items: [
    'Open https://muz4x4.github.io/irig-bluetooth-pageturner/ in Safari, tap Share, then “Add to Home Screen”.',
    'Always open the app from the Home Screen icon. Songs added in a Safari tab are stored separately and won’t appear in the icon app.',
    'Once installed it works with no internet. Songs, stage notes and setlists live on this iPad.',
  ] },
  { title: 'Connect your BlueTurn pedal', items: [
    'Check it has two good AAA batteries, then switch it on with the switch underneath. The blue light blinks: it’s ready to pair for about 30 seconds.',
    'On the iPad: Settings › Bluetooth › tap “iRig BlueTurn” and confirm. When paired, the light stays on and the pedals light up.',
    'Open this app and tap “Pedal” at the top. Press each pedal: the dot turns green and shows the key. If a pedal does nothing, tap “Learn key” and press it.',
    'Any mode works with the app’s defaults (left/right arrows, up/down arrows or Page Up/Down). To pick a mode, hold a pedal while switching on: left = mode 1, right = mode 2, both = mode 3.',
    'After the first time it reconnects by itself when you switch it on. Switch it off after use to save the batteries.',
    'While it’s connected the on-screen keyboard is hidden. To type, tap the keyboard button at the bottom right of the screen, or hold the left pedal for 3 seconds.',
    'Trouble? Switch it off and on, or in Settings › Bluetooth tap ⓘ next to iRig BlueTurn › Forget This Device, then pair again. If it misbehaves, turn off Settings › Accessibility › Keyboards › Full Keyboard Access.',
  ] },
  { title: 'Add songs', items: [
    'From The Pints: Import › Connect Google Drive (once), search by song name, tap “Convert and add”. The Pints is only ever read, never changed.',
    'From Files: Library or Import › “Add PDFs from Files”, then pick one or more PDFs.',
    'To swap a song’s PDF but keep its notes and setlists: Library › ⋯ › Replace PDF.',
  ] },
  { title: 'Library', items: [
    'Tap a song to play it (practice).',
    'Tap the pencil to rename a song. The list is always A–Z.',
    '“Stage notes” opens the editor. ⋯ has Play, Save PDF with stage notes, Replace PDF and Delete.',
  ] },
  { title: 'Setlists', items: [
    'Setlists › “+ New setlist”, then tap the name to change it.',
    'Add songs with + in the library list, or drag them in by the dots.',
    'Drag the dots to reorder, or use the arrows. ✕ removes a song from the set (it stays in the library).',
    'Tap a song in the set to play from that song onwards. “Play setlist” starts at the top.',
  ] },
  { title: 'Play', items: [
    'Pedal: right = next, left = back. At the end of a song, next goes to the next song.',
    'No pedal? Tap the right two-thirds of the screen (or swipe left) for next, the left third (or swipe right) for back, or use the Back / Next buttons.',
    'Portrait shows the whole page. Landscape shows the top half, then the bottom half, then the next page.',
    'Tap the song title to jump to another song in the set. “Buttons” hides or shows Back / Next.',
    'Exit is the big button at the top left.',
  ] },
  { title: 'Run Sheet', items: [
    'Tap “Run Sheet” at the top of the main screen to show or hide it. The first time, tap “Choose the Run Sheet file”, search The Pints and tap “Use as Run Sheet”. It is converted to PDF like the songs.',
    'There is only one Run Sheet. Choosing a new file (the ⋯ button on its title bar) replaces it and the writing on it.',
    'Move it by dragging its title bar. Resize it by dragging the amber corner. Zoom with two fingers or the − and + buttons; drag with one finger to look around.',
    'Its place, size and zoom are remembered, separately for portrait and landscape.',
    'It stays on top of everything. If it is open when you start Play, it stays open until you tap Close. The pedal still turns the song pages.',
    '“Edit” opens the same drawing and text box editor as the songs (no banner). Edit is hidden while playing.',
    'The Run Sheet and its writing are included in every backup.',
  ] },
  { title: 'Stage notes editor', items: [
    'Banner: type it, choose colour and size, and choose first page only or every page. It sits in its own strip above the music.',
    'One finger or the Pencil draws. Two fingers move and zoom. “Fit page” zooms back out.',
    'Text: pick Text, tap the page, type. Drag the round handle to move it. The text has no background; “White outline” keeps it readable over the music.',
    'Erase removes whole lines you touch. Undo steps back. Clear empties the page (the banner stays).',
    'Everything saves by itself. Tap Done when finished.',
  ] },
  { title: 'Pedal (BlueTurn)', items: [
    'Tap “Pedal” at the top to test it. The dot turns green when a press arrives.',
    'Defaults: Right / Down / Page Down / Space = next, Left / Up / Page Up = back. “Learn key” sets any other key.',
    'Pedal presses always turn the page, even while you’re typing in a text box. Space is the one exception: it types a space while you’re typing.',
    'The pedal only reaches the app in front. Don’t use Split View or Slide Over at gigs.',
    'While the pedal is connected, iPadOS may hide the on-screen keyboard. Tap the keyboard button at the bottom right of the screen to type.',
  ] },
  { title: 'Backup and restore', items: [
    'Cloud button at the top: backs up to your own Google Drive › Muz Page Turner. That covers every PDF, all notes, setlists and pedal keys, plus each song as a PDF with the notes drawn in. The 10 newest backups are kept.',
    'Settings › “Save backup file to this iPad”: the same backup as a file in the Files app, no Google needed.',
    'To restore (for example on a new iPad): Settings › “Restore from my Drive” or “Restore from backup file”. This replaces everything on that iPad.',
  ] },
  { title: 'Updates', items: [
    'Tap “Update version …” at the top to check for a new version. New versions also install by themselves when you open the app.',
    'Updating never touches your songs, notes or setlists.',
  ] },
  { title: 'Before a gig', items: [
    'Tap Update, then back up.',
    'Turn on Airplane Mode and play through the setlist once to prove it all works offline.',
    'Settings › Display & Brightness › Auto-Lock › Never.',
    'Optional: Settings › Accessibility › Guided Access, so the pedal and taps can only reach this app.',
    'Test both pedals on the Pedal screen. Charge the iPad and put fresh AAA batteries in the pedal.',
  ] },
  { title: 'Troubleshooting', items: [
    'Pedal does nothing: check that the app is in front and full screen, then press a pedal on the Pedal screen. Re-pair the BlueTurn in iPad Settings › Bluetooth if needed.',
    'Drive says “please connect again”: Google sign-ins last about an hour. Tap Connect Google Drive again.',
    'Screen flashes or jumps: Settings › Troubleshooting › “Show debug info in Play”, repeat the problem, and send a screenshot.',
    'A song looks wrong: Library › ⋯ › Replace PDF with a fresh copy. Your notes stay.',
  ] },
];

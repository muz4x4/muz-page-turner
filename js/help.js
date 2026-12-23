// Help text, shown in the app (Help button) and written to HELP.md by tools/build-help.mjs.
// Plain data only, so it works offline and in Node.
// Rewritten shorter for v1.70.0: say what to tap and what happens, once, in the place people look for it.
export const HELP_INTRO = {
  what: 'Muz Page Turner is your band’s songbook on iPad and iPhone. Pick a set, press the pedal, play. The pages turn all the way through the set, with no internet needed.',
  thumbs: [
    { src: 'help/t-library.jpg', cap: 'Library', sec: 'Library' },
    { src: 'help/t-setlists.jpg', cap: 'Sets', sec: 'Sets' },
    { src: 'help/t-play.jpg', cap: 'Play', sec: 'Play' },
    { src: 'help/t-youtube.jpg', cap: 'YouTube', sec: 'YouTube' },
    { src: 'help/t-editsong.jpg', cap: 'Edit Song', sec: 'Edit Song' },
  ],
  why: [
    'Hands free on stage: the pedal turns pages and goes straight into the next song.',
    'Never let down by Wi-Fi: songs, notes and sets live on your device.',
    'Practise smarter: play any set as YouTube videos, slow them down and jump back.',
  ],
};

export const HELP = [
  { title: 'Before a gig', items: [
    'Tap Update, then back up. Don’t update on the day of a gig.',
    'Turn on Airplane Mode, keep Bluetooth on for the pedal, and play the set through once, to prove it all works offline.',
    'Settings › Display & Brightness › Auto-Lock › Never. Charge the iPad, put fresh AAA batteries in the pedal, and test both pedals.',
    'Optional: Settings › Accessibility › Guided Access, so the pedal and taps only reach this app.',
  ] },
  { title: 'Install and open', items: [
    'In Safari open https://muz4x4.github.io/muz-page-turner/, then Share › “Add to Home Screen”. The same on iPhone.',
    'Always open it from the Home Screen icon. Songs added in a Safari tab are kept separately.',
    'Each device keeps its own songs. To copy everything to another one: back up on the first, then Restore on the second. Restore replaces everything there.',
    'Only The Pints, YouTube and Google Drive backups need internet.',
  ] },
  { title: 'Pedal (BlueTurn)', items: [
    'Switch the pedal on. While the blue light blinks: iPad Settings › Bluetooth › “iRig BlueTurn”. After that it connects by itself.',
    'Tap “Pedal” at the top and press each pedal: the dot turns green. If one does nothing, tap “Learn key” and press it.',
    'Pedal presses turn the page even while you type. They only reach the app in front, so no Split View at gigs.',
    'The on-screen keyboard hides while the pedal is connected. The keyboard button at the bottom right of the screen brings it up.',
    'Trouble? Switch it off and on, or Settings › Bluetooth › ⓘ › Forget This Device and pair again. Turn off Settings › Accessibility › Keyboards › Full Keyboard Access.',
  ] },
  { title: 'Play', items: [
    'Pedal right = next, left = back. After the last page it goes into the next song.',
    'No pedal? Tap the right two-thirds of the page (or swipe left) for next, the left third for back, or use the blue ‹ › buttons. They hide once you use the pedal and come back when you touch the screen.',
    'Pinch to zoom, drag with one finger to move: the same on every sheet screen. “Normal size” goes back, and so does turning the page. The ? at the top lists everything the screen can do.',
    'Landscape has Half page (biggest, repeats a line or two so none is missed), Whole page and 2 pages. The choice is remembered.',
    'Tap the song name for the set’s list. Type in its search box to find any song in your Library: it plays once, then you go back to your place in the set. A pedal press closes the list.',
    'Left Play by accident? Tap “Resume” in the Library or the Play window. It is kept for a day.',
    'Edit Song opens the page you are on. Done brings you back to the same place.',
    'If a song’s file is damaged, Play says so. The pedal still moves on.',
  ] },
  { title: 'Library', items: [
    'Tap a song to play it. Tap ⋯ for its name and artist, YouTube link, PDF, or to delete it.',
    '“+ Add songs” has every way to add: YouTube, The Pints, Paste chords, and PDFs from Files.',
    'Find songs by typing a title or artist, or tap Artist to pick one. All, Sheets and Videos filter the list. Slide down the A–Z strip to jump.',
    '“Standard” marks a song on the app’s own sheet layout. The key shows amber (“G → A”) when it is transposed.',
    '“Tidy names…” suggests clean names and artists, and is the place to swap a song and artist that are back to front (⇄). “Show every song” lists the rest. Nothing changes until you tap Apply, and there is Undo.',
    'To delete songs or set the artist on several at once, tap the ticked square beside the search box.',
  ] },
  { title: 'The Pints', items: [
    '“+ Add songs” › From The Pints › Connect Google Drive. Search by name, then “Convert and add”.',
    'The Pints is only ever read. Nothing in it is changed, moved or deleted.',
    'Already have the song as a video? The button says “Add this sheet to your video song”, so you don’t get it twice. If the names don’t match: ⋯ on the video song › “Find its sheet in The Pints”.',
  ] },
  { title: 'Sets', items: [
    'Tap a set at the top, or “All sets…” for every set and “+ New set”. Tap its name to rename it.',
    'The 5 sets at the top are the ones you play most, counted once a day. They seldom move: a set goes up only after 3 more days of playing than the one before it.',
    '+ adds a library song (or drag it across). Adding a song twice asks first. Drag the dots to change the order.',
    '− takes a song out, with Undo. It stays in the Library.',
    'Tap a song to play from there, or “Play set” from the top. “Sheets” is for the stage; “YouTube” plays each song’s video.',
    'The arrow button on a song moves or copies it to another set. For several songs, tap the ticked square first.',
    '⋯ beside “Play set”: send, import, copy, move, merge or delete the whole set.',
  ] },
  { title: 'Gigs and Run Sheet', items: [
    'Each gig has its own sets and Run Sheet. Songs, notes, keys and videos are shared by all gigs.',
    '“My usual sets” is your starting point and can’t be deleted. Sets › Change gig › “+ New gig” copies it, then change a few songs for the venue.',
    '⋯ on a gig: rename, date, duplicate, archive or delete. Tick “Practice” for practice gigs.',
    '“Run Sheet” at the top shows the gig’s running order in a window that stays on top in Play. Pinch to zoom it. The first time, pick the file from The Pints’ “Play Lists”. Its ⋯ picks another file.',
  ] },
  { title: 'YouTube', items: [
    'Tap “+ YouTube” on a song and paste a link (in YouTube: Share › Copy link). After that the red button opens the video.',
    'Songs that are only a video: “+ Add songs” › From YouTube. Paste one link, several (one per line), or a playlist, which also makes a set. Tap the song’s name and the video starts. The first one after opening the app may need a second tap.',
    'The main buttons are always there. “More buttons” adds the small steps back, Auto-next and the Start or Resume choice.',
    'Set start: play to where the song begins and tap “Set start”. The video opens there from then on. It locks after that; tap “Locked” to change it within 15 seconds.',
    '“Start” and “Resume” (under More buttons): open videos at the start mark, or where you stopped.',
    'In a set, the video follows the sheet when you turn to the next song. “Mini” makes it a small window so you can read the music.',
    '“Video note” writes a note above the video, or attaches a PDF to make it a normal song.',
    'No ads with YouTube Premium: sign in at youtube.com in Safari, turn off Settings › Apps › Safari › Prevent Cross-Site Tracking and leave it off, then close and reopen the app.',
  ] },
  { title: 'Edit Song', items: [
    'Apple Pencil draws, one finger moves the page, a pinch zooms. “Finger draw” lets a finger draw; two fingers then move the page. The ? beside the page number lists the rest.',
    'Text: tap the page to add a box, drag to move it, tap it again to type. The bin deletes it.',
    'Banner: your stage note, right above the first line of the sheet. It never covers printing, your drawings or text boxes.',
    'Key: choose “Play in” and the chords change on the sheet. If the guess is wrong, set “Song is in” first. The PDF itself is not changed.',
    'Everything saves as you go. Done is at the top right. If it says “Not saved”, keep the song open, free some space and tap Try again.',
  ] },
  { title: 'Standard sheet', items: [
    'The app’s own clean layout: the same on every song, with big black chords above the words. Edit Song › “Make standard”. Scanned pages (pictures) can’t be read.',
    'The Check screen shows your original beside it. Amber items need a look, blue ones are just so you know. Tap one to see it, Edit to fix it, OK to clear it. Pinch zooms both sheets. The blue ‹ › buttons and the pedal turn both, back at normal size. If one sheet has fewer pages, it stays on its last page.',
    'To fix a chord, move the [chord] to the right letter. “? Shorthand” above the words shows everything you can type, with its result: tap an example to put it in at the cursor.',
    'Repeats: type Chorus x2 and a bold ×2 shows beside the section name. For a few lines, select them and tap “× Repeat”: they get square brackets, a light background and a bold ×2 at the end. Then tap the number of times, or “No repeat” to take it off. Any number works: x3, x 3, (x3) and 3x all mean the same.',
    'Repeated parts stay on one page when they fit. If one is longer than a page, its brackets stay open at the page end and the ×2 comes at the real end. Smaller PDF text or 2 columns may fit it on one.',
    'Solos: type Guitar solo, Solo: Guitar, Drum solo, Bass solo and so on, on a line of its own, and it gets a grey band like Verse and Chorus. A plain Solo works too.',
    'Bold: select words and tap B.',
    'Your original PDF is always kept. Edit Song › “Use original” lets you just compare, or switch back. Each sheet keeps its own drawings.',
  ] },
  { title: 'Paste chords', items: [
    'For songs that aren’t in The Pints. Copy the chords and words from a website, then “+ Add songs” › Paste chords, tap the box and Paste. The app never fetches anything from websites.',
    'The sheet updates as you type. Tap a word on it to put the cursor there in the words. “? Shorthand” shows what you can type for chords, sections, repeats, bold and more.',
    'Tap Artist to pick one you already have, or type a new one. Choose the PDF text size, 1 or 2 columns, and chords above the words or [inline]. Then “Add to Library”.',
    'Cancel asks first if you have typed or pasted something.',
  ] },
  { title: 'Send sets or gigs to a friend', items: [
    'Sets › ⋯ › “Send to a friend…”. Tick gigs or sets, choose what goes with them, then Mail, Messages or AirDrop.',
    'Your friend saves the file, then Sets › ⋯ › “Import a set or gig…”. Songs they already have are kept as they are. Undo for 30 seconds.',
  ] },
  { title: 'Backup and restore', items: [
    'The cloud button backs up everything to your own Google Drive. Nothing is sent until you tap “Back up now”. Keep the app open with the screen on until it says “Backed up”.',
    'Its dot: green = backed up, yellow = some changes since, red = back up soon.',
    '“Not checked, connect Google” (a small ? on narrow screens) means the app couldn’t look for newer data from your other devices.',
    'Using two devices? Change songs on one, back up, then tap “Get it” on the blue bar on the other. Nothing is merged.',
    'No Google? Settings › “Save backup file to this iPad”.',
    'Restore is in Settings, in Full only. It replaces everything on the device. It shows which backup and how many songs first, and warns you about changes that aren’t backed up.',
  ] },
  { title: 'Simple or Full', items: [
    'The switch at the top. Simple is for playing: find a song (All, Sheets or Videos), pick a set, Play. It hides everything that adds, edits, restores or deletes, so it is safe to hand over.',
    'There is no code: anyone can tap Full. Each device remembers its own choice.',
  ] },
  { title: 'Updates and fixes', items: [
    'Tap the version number at the top to update. Songs, notes and sets are never touched, and it waits until you close Play or Edit Song.',
    'Google says “please connect again”: sign-ins last about an hour. Connect again.',
    'The video picture looks cut off: tap the round arrows button at the top left of the video.',
    'A song looks wrong: ⋯ › “Replace PDF…” with a fresh copy. If any notes would go, it lists them first.',
    'Something else: Settings › Troubleshooting › “Show debug info in Play”, make it happen again and send a screenshot.',
  ] },
];

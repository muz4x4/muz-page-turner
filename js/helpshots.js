// Help screenshots (help/*.jpg) with numbered pink highlights; each note matches its number.
// Made by a script from the real app (iPad portrait). Keyed by Help section title.
export const HELP_SHOTS = {
  "Library": [
    { src: 'help/library.jpg', alt: "Library screen", notes: ["Update: get the newest version of the app", "Pedal: green when the BlueTurn is working", "Run Sheet for the gig", "Back up to your Google Drive", "Play: pick a set and play", "Search your songs", "Add songs: YouTube links, from The Pints, or PDFs from Files", "Select several songs (to delete them)", "Filter: All, Sheets, YouTube only and more", "Drag to change the name column width", "Tap a song name to play it", "YouTube: open the song’s video (+ YouTube adds a link)", "Edit Song: banner, drawing, text and key", "⋯ More: rename, delete and more", "A–Z: jump down the list"] },
  ],
  "Setlists": [
    { src: 'help/setlists.jpg', alt: "Setlists screen", notes: ["Change gig (each gig has its own sets)", "Set tiles: tap one to open it; All sets… lists every set", "Play the set from the top", "Select icon (ticked square, left of the set name) to move, copy or remove several songs", "Drag the dots to reorder", "⇄ Move or copy this song to another set", "+ Add YouTube links straight into this set", "+ adds a library song to the set (or drag it across)"] },
  ],
  "Play": [
    { src: 'help/play.jpg', alt: "Play screen with sheet music", notes: ["Tap the title to jump to another song", "Open this song’s YouTube video", "Edit Song: change this song, then Done comes back here", "Tap zones: shows where to tap the page", "Show or hide the big blue ‹ › buttons", "Exit Play (top right, like Close and Done everywhere)", "Banner: your stage note above page 1", "Big blue › next (‹ on the left goes back), the same as the pedal"] },
  ],
  "YouTube video for a song": [
    { src: 'help/youtube.jpg', alt: "YouTube player buttons", notes: ["Song: place in the set, and the title", "Big Play / Pause, and jump 10 s forward or back", "Time: where you are in the video", "Previous / Next song (grey when there is none)", "Auto-next on or off", "Small steps back: 1, 2, 3 or 5 seconds", "Start mark: Start, Set start, 0:00, and Fine-tune with its ✕", "Speed: − and + steps, or tap a speed", "Drag the bar to make the buttons bigger or smaller", "⚙ Arrange the panels"] },
    { src: 'help/arrange.jpg', alt: "Arranging the YouTube buttons", notes: ["Drag a blue border to resize panels", "Grow / Spread: how the buttons fill the panel", "✕ hides a panel", "Arrange window: show hidden panels, Reset, Cancel or Save"] },
  ],
  "Standard sheet for your Pints songs": [
    { src: 'help/std-make.jpg', alt: "Make standard button in Edit Song", notes: ["Make standard: read the words and chords from this PDF and lay them out as a standard sheet (later it says Edit standard)"] },
    { src: 'help/check.jpg', alt: "Check screen: original and standard sheet side by side", notes: ["Your original PDF", "The new standard sheet", "A highlight: tap it to fix that line", "Things to check, numbered like the highlights", "OK clears it, Edit opens the words at that line", "Go through the pages", "Edit text: the words and sheet side by side", "Use standard sheet: save it (your original is kept)"] },
    { src: 'help/std-edit.jpg', alt: "Words editor: words on the left, sheet on the right", notes: ["The words and chords. Put a [chord] just before the letter it lands on", "Text size of this box", "What was found: chord lines, sections and the key", "Sheet text size, columns, and chords above the words or [inline]", "Drag this bar to change the widths", "The sheet updates as you type", "Go through the pages", "Save your changes and go back to the comparison", "Use standard sheet: save it (your original is kept)"] },
  ],
  "Edit Song": [
    { src: 'help/editsong.jpg', alt: "Edit Song tools", notes: ["Draw (Apple Pencil or finger)", "Text: tap the page to add a text box", "Erase drawings", "Finger draw on or off (Pencil always draws)", "Banner: the stage note above page 1", "Key: set the key and transpose chords", "Hide the tools", "Done: save and close (top right)", "Big blue › next page (‹ on the left goes back)"] },
  ],
  "Backup and restore": [
    { src: 'help/settings.jpg', alt: "Backup and sharing in Settings", notes: ["Back up to your own Google Drive", "Restore from a Drive backup", "Backup file on this iPad (no internet needed)", "Share chosen gigs with the band", "Import a band share (adds, never wipes)"] },
  ],
};

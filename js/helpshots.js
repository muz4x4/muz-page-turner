// Help screenshots (help/*.jpg) with numbered pink highlights; each note matches its number.
// Taken from the real app with made-up songs. Keyed by Help section title.
export const HELP_SHOTS = {
  'Play': [
    { src: 'help/play.jpg', alt: 'Play screen with sheet music', notes: ['The set’s song list, and find any song', 'Which page you are on', 'Everything this screen can do', 'Edit Song: Done comes back here', 'Exit', 'Next (‹ on the left goes back), the same as the pedal'] },
  ],
  'Library': [
    { src: 'help/library.jpg', alt: 'Library screen', notes: ['Tap a song to play it', 'Add songs, every way', 'All, sheets or videos', 'Search songs', 'Pick an artist', 'Tidy names', 'Select several songs', 'Open the song’s video (+ YouTube adds a link)', 'Edit Song: banner, drawing, text and key', 'Name and artist, PDF, delete and more', 'Jump down the list'] },
  ],
  'Sets': [
    { src: 'help/setlists.jpg', alt: 'Sets screen', notes: ['Change gig: each gig has its own sets', 'Tap a set to open it', 'Play the set from the top', 'Send, import, copy, move, merge or delete', 'Select several songs', 'Drag to change the order', 'Move or copy to another set', 'Take out of this set', 'Add to this set'] },
  ],
  'YouTube': [
    { src: 'help/youtube.jpg', alt: 'YouTube player buttons', notes: ['Play or Pause', 'Back 10 seconds', 'Previous and next song (grey when there is none)', 'Go to the beginning, or mark where the song starts', 'Speed', 'More buttons: small steps, Auto-next, Start or Resume', 'Write a note for this video, or attach a PDF'] },
  ],
  'Edit Song': [
    { src: 'help/editsong.jpg', alt: 'Edit Song tools', notes: ['Which sheet the song plays: tap the other one to switch', 'Edit the words and chords of the standard sheet', 'See both sheets side by side', 'What this screen can do', 'Done', 'Draw', 'Text: tap the page to add a box', 'Beat: make a few bars of rhythm', 'Erase drawings', 'Finger draw on or off (Pencil always draws)', 'Banner: your stage note', 'Key: change the chords', 'Fit the page to the width or height'] },
  ],
  'Standard sheet': [
    { src: 'help/std-make.jpg', alt: 'Make standard button in Edit Song', notes: ['Make standard. Once made, it says Standard, and one tap switches between the two'] },
    { src: 'help/check.jpg', alt: 'Check screen: original and standard sheet side by side', notes: ['Your original', 'The new standard sheet', 'Tap a highlight to fix that line', 'What to check, with matching numbers', 'OK clears it, Edit opens the words there', 'Change page', 'The words and sheet side by side', 'Save it (your original is kept)'] },
    { src: 'help/std-edit.jpg', alt: 'Words editor: words on the left, sheet on the right', notes: ['The words. Put each [chord] just before its letter', 'Repeat the selected lines, Bold, and every shorthand', 'Text size of this box', 'What was found', 'PDF text size, columns and chord style', 'Drag to change the widths', 'The sheet updates as you type', 'Change page', 'Save and go back to the comparison', 'Save it (your original is kept)'] },
  ],
  'Backup and restore': [
    { src: 'help/settings.jpg', alt: 'Backup in Settings', notes: ['Back up to your own Google Drive', 'Restore a Drive backup', 'Save a backup file, no Google needed', 'Restore a backup file'] },
  ],
};

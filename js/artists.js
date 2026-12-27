// Artists: one name per artist, picked from a type-ahead list so spellings stay the same (Muz).
// Also the "Tidy names & artists" suggestions: split "Title - Artist - G" names, fix spellings, and fill in
// the artist for well-known songs that came from the band's folder without one. Suggestions are only applied after review.
import { h, icon, modal, actionHead, toast, clearable } from './ui.js';
import { state, saveSong, sortSongs } from './store.js';
import { bandFolder } from './drive.js';

// Different spellings of the same artist -> one name.
const ALIAS = {
  'ccr': 'Creedence Clearwater Revival', 'creedence': 'Creedence Clearwater Revival',
  'beatles': 'The Beatles', 'rolling stones': 'The Rolling Stones', 'the eagles': 'Eagles',
  'jcm': 'John Mellencamp', 'john couger melloncamp': 'John Mellencamp', 'john cougar mellencamp': 'John Mellencamp', 'john cougar': 'John Mellencamp',
  'byran adams': 'Bryan Adams', 'fast ball': 'Fastball', 'blue bros': 'The Blues Brothers', 'blues brothers': 'The Blues Brothers',
  'eddie rabbit': 'Eddie Rabbitt', 'jimmy buffet': 'Jimmy Buffett', 'suzie q smokie': 'Suzi Quatro & Chris Norman',
  'pretenders': 'The Pretenders', 'angels': 'The Angels', 'church': 'The Church', 'badloves': 'The Badloves', 'wallflowers': 'The Wallflowers',
  'black sorrows': 'The Black Sorrows',
};
// Well-known songs: normalised title -> [clean title, artist, check?]. "check" = more than one well-known version.
const KNOWN = {
  '500 miles': ['500 Miles', 'The Proclaimers'], 'all of me': ['All of Me', 'John Legend', 1],
  'already gone': ['Already Gone', 'Eagles'], 'baby i got you on my mind': ['Baby I Got You on My Mind', 'Powderfinger'],
  'before to long': ['Before Too Long', 'Paul Kelly'], 'before too long': ['Before Too Long', 'Paul Kelly'],
  'better be home soon': ['Better Be Home Soon', 'Crowded House'], 'boot scootin boogie': ['Boot Scootin’ Boogie', 'Brooks & Dunn'],
  'brown eyed girl': ['Brown Eyed Girl', 'Van Morrison'], 'cant take my eyes off you': ['Can’t Take My Eyes Off You', 'Frankie Valli'],
  'closing time': ['Closing Time', 'Semisonic'], 'concrete and clay': ['Concrete and Clay', 'Unit 4 + 2'],
  'copperhead road': ['Copperhead Road', 'Steve Earle'], 'cruel to be kind': ['Cruel to Be Kind', 'Nick Lowe'],
  'dream lover': ['Dream Lover', 'Bobby Darin'], 'dreams': ['Dreams', 'Fleetwood Mac', 1], 'dumb things': ['Dumb Things', 'Paul Kelly'],
  'folsom prison': ['Folsom Prison Blues', 'Johnny Cash'], 'from me to you': ['From Me to You', 'The Beatles'],
  'give me a home among the gum trees': ['Give Me a Home Among the Gum Trees', 'John Williamson'],
  'have you ever seen the rain': ['Have You Ever Seen the Rain', 'Creedence Clearwater Revival'],
  'heard it through the grapevine': ['Heard It Through the Grapevine', 'Marvin Gaye', 1], 'hit run': ['Hit & Run', 'Jo Jo Zep & The Falcons', 1],
  'honky tonk woman': ['Honky Tonk Women', 'The Rolling Stones'], 'i can help': ['I Can Help', 'Billy Swan'],
  'i saw her standing there': ['I Saw Her Standing There', 'The Beatles'], 'i wont back down': ['I Won’t Back Down', 'Tom Petty'],
  'im a believer': ['I’m a Believer', 'The Monkees'], 'jack and diane': ['Jack and Diane', 'John Mellencamp'],
  'lay your love on me': ['Lay Your Love on Me', 'Racey'], 'learn to fly': ['Learn to Fly', 'Foo Fighters'],
  'lido': ['Lido Shuffle', 'Boz Scaggs', 1], 'longcool woman in a black dress': ['Long Cool Woman in a Black Dress', 'The Hollies'],
  'long cool woman in a black dress': ['Long Cool Woman in a Black Dress', 'The Hollies'],
  'most people i know': ['Most People I Know', 'Billy Thorpe'], 'my girl': ['My Girl', 'The Temptations'],
  'on the road again': ['On the Road Again', 'Willie Nelson'], 'one of these nights': ['One of These Nights', 'Eagles'],
  'only to be with you': ['Only to Be with You', 'Roachford', 1], 'peaceful easy feeling': ['Peaceful Easy Feeling', 'Eagles'],
  'queen of hearts': ['Queen of Hearts', 'Juice Newton', 1], 'six days on the road': ['Six Days on the Road', 'Dave Dudley'],
  'spooky': ['Spooky', 'Classics IV', 1], 'stray cat strut': ['Stray Cat Strut', 'Stray Cats'],
  'streets of your town': ['Streets of Your Town', 'The Go-Betweens'], 'summer of 69': ['Summer of ’69', 'Bryan Adams'],
  'sweet caroline': ['Sweet Caroline', 'Neil Diamond'], 'take a long line': ['Take a Long Line', 'The Angels'],
  'take me home country roads': ['Take Me Home, Country Roads', 'John Denver'],
  'the boys are back in town': ['The Boys Are Back in Town', 'Thin Lizzy'], 'the gambler': ['The Gambler', 'Kenny Rogers'],
  'ticket to ride': ['Ticket to Ride', 'The Beatles'], 'tip of my tongue': ['Tip of My Tongue', 'Diesel', 1],
  'to love somebody': ['To Love Somebody', 'Bee Gees'], 'wagon wheel': ['Wagon Wheel', 'Old Crow Medicine Show', 1],
  'way out west': ['Way Out West', 'James Blundell & James Reyne'],
  'we gotta get outa this place': ['We Gotta Get Out of This Place', 'The Animals'],
  'who can it be now': ['Who Can It Be Now?', 'Men at Work'], 'you got it': ['You Got It', 'Roy Orbison'],
  'you may be right': ['You May Be Right', 'Billy Joel'],
  // spelling fixes in titles that do have an artist
  'ballad or john yoko': ['The Ballad of John & Yoko'], 'taking care of buisness': ['Takin’ Care of Business'],
  'rubbleseat': ['Rumbleseat'], 'its still rock nroll to me': ['It’s Still Rock and Roll to Me'],
  'under the milkyway': ['Under the Milky Way'], 'come as you are': ['Come As You Are'],
};
// Well-known artists, so "Cold Chisel - Khe Sanh" (artist first) can be spotted and turned round (Muz, v1.62.0).
const ARTISTS = `ABBA|AC/DC|Adele|Aerosmith|a-ha|Air Supply|Alanis Morissette|Alice Cooper|America|Australian Crawl|Avril Lavigne|Bachman-Turner Overdrive|Bad Company|Barry Manilow|Bee Gees|Ben E. King|Bernard Fanning|Bill Withers|Billy Idol|Billy Joel|Billy Ray Cyrus|Billy Swan|Billy Thorpe|Bob Dylan|Bob Marley|Bob Seger|Bon Jovi|Bobby Darin|Bon Iver|Boney M|Boston|Boz Scaggs|Brooks & Dunn|Bruce Springsteen|Bruno Mars|Bryan Adams|Buddy Holly|Cat Stevens|Chicago|Choirboys|Chuck Berry|Classics IV|Coldplay|Cold Chisel|Creedence Clearwater Revival|Crowded House|Daddy Cool|Daryl Braithwite|Daryl Braithwaite|Dave Dudley|David Bowie|Deep Purple|Def Leppard|Diesel|Dire Straits|Divinyls|Dolly Parton|Doobie Brothers|The Doobie Brothers|Dragon|Duran Duran|Eagles|Ed Sheeran|Eddie Rabbitt|Electric Light Orchestra|ELO|Elton John|Elvis|Elvis Presley|Elvis Costello|Eric Clapton|Eurythmics|Farnham|John Farnham|Fastball|Fleetwood Mac|Foo Fighters|Frank Sinatra|Frankie Valli|Garth Brooks|Genesis|George Harrison|George Michael|Glen Campbell|Goanna|Green Day|Guns N' Roses|Hall & Oates|Hank Williams|Hoodoo Gurus|Hunters & Collectors|Icehouse|INXS|James Blundell|James Reyne|James Taylor|Jet|Jimmy Barnes|Jimmy Buffett|Jimmy Cliff|Jo Jo Zep & The Falcons|Joe Cocker|John Denver|John Legend|John Lennon|John Mellencamp|John Paul Young|John Williamson|Johnny Cash|Johnny O'Keefe|Journey|Juice Newton|Kasey Chambers|Keith Urban|Kenny Loggins|Kenny Rogers|Kings of Leon|Kiss|Led Zeppelin|Leonard Cohen|Linda Ronstadt|Little River Band|Lionel Richie|Lynyrd Skynyrd|Mark Seymour|Marvin Gaye|Meat Loaf|Men at Work|Mental As Anything|Midnight Oil|Mondo Rock|Neil Diamond|Neil Young|Nick Lowe|Nirvana|Noiseworks|Oasis|Olivia Newton-John|Old Crow Medicine Show|Otis Redding|Paul Kelly|Paul McCartney|Paul Simon|Pearl Jam|Pink Floyd|Phil Collins|Powderfinger|Prince|Queen|R.E.M.|Racey|REO Speedwagon|Richard Clapton|Rick Springfield|Roachford|Rob Thomas|Rod Stewart|Roy Orbison|Ross Wilson|Russell Morris|Santana|Semisonic|Shakin' Stevens|Shania Twain|Sheryl Crow|Shocking Blue|Simon & Garfunkel|Skyhooks|Slim Dusty|Steely Dan|Stealers Wheel|Steve Earle|Steve Miller Band|Stevie Wonder|Sting|Stone Temple Pilots|Stray Cats|Sunnyboys|Sunnyboy|Supertramp|Suzi Quatro|Taylor Swift|Ted Mulry Gang|Thin Lizzy|Tina Turner|Toto|Tom Petty|Tom Petty and the Heartbreakers|U2|Unit 4 + 2|Van Halen|Van Morrison|Vanessa Amorosi|Weezer|Willie Nelson|Wings|Yothu Yindi|You Am I|ZZ Top|The Angels|The Animals|The Badloves|The Beach Boys|The Beatles|The Black Crowes|The Black Sorrows|The Blues Brothers|The Cars|The Church|The Clash|The Cranberries|The Easybeats|The Everly Brothers|The Go-Betweens|The Hollies|The Killers|The Kinks|The Living End|The Mamas & the Papas|The Monkees|The Police|The Pretenders|The Proclaimers|The Rolling Stones|The Saints|The Seekers|The Shadows|The Superjesus|The Temptations|The Wallflowers|The Who|The Whitlams|The Zombies|Thirsty Merc|Toni Childs|Uncle Kracker|Kylie Minogue|Men Without Hats|Bachman Turner Overdrive|BTO|Status Quo|Dr Hook|Dr. Hook|Smokie|Chris Norman|Suzi Quatro & Chris Norman|Wheatus|Wham!|Johnny Rivers|Hootie & the Blowfish|Counting Crows|Matchbox Twenty|Third Eye Blind|Gin Blossoms|Tom Jones|Engelbert Humperdinck|Bobby McFerrin|Chris Isaak|Dean Martin|Louis Armstrong|Nat King Cole|Michael Bublé|Daryl Hall & John Oates|Jackson Browne|Gordon Lightfoot|Kris Kristofferson|Merle Haggard|Waylon Jennings|Charlie Daniels Band|Alan Jackson|George Strait|Luke Combs|Chris Stapleton|Lee Kernaghan|Troy Cassar-Daley|Missy Higgins|Ben Lee|Pete Murray|John Butler Trio|The Cat Empire|Spiderbait|Silverchair|Grinspoon|Killing Heidi|Shannon Noll|Guy Sebastian|Delta Goodrem|Jessica Mauboy|Ian Moss|Sherbet|Hush|Mi-Sex|Models|Split Enz|Real Life|Pseudo Echo|1927|Dragon|Moving Pictures|Matt Finish|The Radiators|Rose Tattoo|The Screaming Jets|The Choirboys|Jon English|Dave Warner|Angry Anderson|Rolling Stones|Beatles|CCR`;
const ARTIST_SET = new Set(ARTISTS.split('|').map(a => normA(a)));
function normA(t) { return (t || '').toLowerCase().replace(/[’'`.,!?()]/g, '').replace(/&/g, ' and ').replace(/\band\b/g, ' ').replace(/^the /, '').replace(/\s+/g, ' ').trim(); }
// Bits after the title that are not an artist: a key, capo, "NEW", "chords", version numbers...
const KEYISH = /^(?:[A-G][#b]?m?(?:\s*capo.*)?|capo.*|no capo|new|chords?|\d+(?:st|nd|rd|th)?)$/i;
const isBandName = t => !!bandFolder() && norm(t) === norm(bandFolder().name);   // a file named "Song - our band"

export const norm = t => (t || '').toLowerCase().replace(/[’'`.,!?()]/g, '').replace(/&/g, ' ').replace(/\s+/g, ' ').trim();
// One spelling per artist: aliases first, then any artist we already know (ignoring case and punctuation).
const KNOWN_ARTISTS = () => {
  const m = new Map();
  for (const v of Object.values(ALIAS)) m.set(norm(v), v);
  for (const v of Object.values(KNOWN)) if (v[1]) m.set(norm(v[1]), v[1]);
  for (const s of state.songs) if (s.artist) m.set(norm(s.artist), s.artist);
  return m;
};
export const cleanArtist = a => { const t = (a || '').replace(/\s+/g, ' ').trim(); if (!t) return ''; return ALIAS[norm(t)] || KNOWN_ARTISTS().get(norm(t)) || t; };
// Song-title style for every title: capitals on the main words, small words lower case (Fly Me to the Moon).
const SMALL = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'but', 'as']);
// How sure we are that a bit of a name is an artist (2 = well known, 1 = already an artist on 2+ other songs) or a song title.
function artistScore(p, song) {
  const n = normA(p); if (!n) return 0;
  if (ARTIST_SET.has(n) || ALIAS[norm(p)] || Object.values(KNOWN).some(v => v[1] && normA(v[1]) === n)) return 2;
  // already the artist on 2+ other songs, or the song name of 2+ other songs that have an artist (an earlier swap)
  const others = state.songs.filter(o => o !== song);
  return others.filter(o => o.artist && normA(o.artist) === n).length >= 2 || others.filter(o => o.artist && normA(o.name) === n).length >= 2 ? 1 : 0;
}
const titleScore = p => KNOWN[norm(p)] ? 2 : 0;
// True when the first part looks like the artist and the second like the song title.
function looksSwapped(first, second, song) {
  if (!first || !second) return 0;
  const a1 = artistScore(first, song), a2 = artistScore(second, song), t1 = titleScore(first), t2 = titleScore(second);
  if (t1 || a2 >= a1 && !t2) return 0;
  if (a1 > a2) return a1 === 2 || t2 ? 2 : 1;
  return t2 && !a2 ? 2 : 0;
}
const titleCase = t => t.split(' ').map((w, i, all) => {
  if (/[A-Z].*[A-Z]/.test(w.slice(1)) && w !== w.toUpperCase()) return w;                 // McDonald, iPod-style words stay
  const l = w.toLowerCase();
  if (i > 0 && i < all.length - 1 && SMALL.has(l)) return l;
  return l.replace(/^([("'‘“]?)(\p{L})/u, (m, p, c) => p + c.toUpperCase());
}).join(' ');

// A suggestion for one song: { title, artist, extra, check, why } or null when nothing would change.
export function suggest(song) {
  // YouTube and chord-site names: "Cold Chisel - Khe Sanh (Official Video)", "Khe Sanh Chords by Cold Chisel"
  const raw = song.name.replace(/\s*[([][^)\]]*\b(?:official|lyrics?|audio|video|hd|hq|remaster(?:ed)?|visuali[sz]er)\b[^)\]]*[)\]]/gi, '')
    .replace(/^(.+?)\s+(?:chords?|tabs?|lyrics|ukulele chords)\s+by\s+(.+)$/i, '$1 - $2').replace(/\s+/g, ' ').trim();
  let parts = raw.split(/\s+[-–—|]\s+/), title = parts.shift();
  let artist = '', extra = [];
  for (const p of parts) { if (!artist && !KEYISH.test(p.trim()) && !isBandName(p)) artist = p.trim(); else extra.push(p.trim()); }
  // Artist and song the wrong way round (Muz, v1.62.0): in the name ("Cold Chisel - Khe Sanh"),
  // or after an earlier tidy (name "Cold Chisel", artist "Khe Sanh"). Shown as a suggestion only.
  let swapped = 0;
  if (song.artist && !artist && (swapped = looksSwapped(title, song.artist, song))) { artist = title; title = song.artist; }
  else if (song.artist && artist && normA(title) === normA(song.artist)) { title = artist; artist = song.artist; swapped = 2; }
  else if (artist && (swapped = looksSwapped(title, artist, song))) [title, artist] = [artist, title];
  // "Already Gone chords INTRO E B A A X2", "Dream Lover chords", "Dreams 3", "Jet Airliner - Steve Miller Band E"
  const m = title.match(/^(.*?)\s+chords\b(.*)$/i); if (m) { title = m[1]; if (m[2].trim()) extra.push(m[2].trim()); }
  const v = title.match(/^(.*\D)\s+(\d)$/); if (v && !/^\d+$/.test(v[1])) title = v[1];
  const ak = artist.match(/^(.*?)\s+([A-G][#b]?m?)$/); if (ak) { artist = ak[1]; extra.push(ak[2]); }
  title = titleCase(title.trim());
  const k = KNOWN[norm(title)];
  let check = false;
  if (k) { title = k[0]; if (!artist && k[1]) { artist = k[1]; check = !!k[2]; } }
  artist = cleanArtist(swapped ? artist : song.artist || artist);
  if (swapped === 1) check = true;
  const keep = extra.filter(x => !isBandName(x) && !/^(new|chords?|\d)$/i.test(x));
  if (keep.length && state.songs.some(o => o !== song && suggestTitleOnly(o) === norm(title))) title += ` (${keep.join(', ')})`;   // two versions: keep what tells them apart
  if (title === song.name && artist === (song.artist || '')) return null;
  return { title, artist, check, swapped: !!swapped };
}
const suggestTitleOnly = s => { const t = s.name.split(/\s+[-–—]\s+/)[0].replace(/\s+chords\b.*$/i, '').replace(/^(.*\D)\s+\d$/, '$1'); const k = KNOWN[norm(t)]; return norm(k ? k[0] : t); };

export function allArtists() {
  const c = new Map();
  for (const s of state.songs) if (s.artist) c.set(s.artist, (c.get(s.artist) || 0) + 1);
  return [...c.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, n]) => ({ name, n }));
}

// “Song name - Artist” for list rows, with the artist part a little lighter.
export const nameParts = s => [s.name, ...(s.artist ? [h('span', { class: 'nm-art' }, ' - ' + s.artist)] : [])];

// Type-ahead artist box: shows matching artists as big rows; tap one, or keep typing for a new artist.
export function artistInput(value, onPick) {
  const inp = h('input', { class: 'text-input', value: value || '', placeholder: 'Start typing an artist', 'aria-label': 'Artist', autocomplete: 'off', autocapitalize: 'words' });
  const list = h('div', { class: 'ar-sugg' });
  const draw = () => {
    const t = norm(inp.value), all = allArtists();
    const hits = all.filter(a => !t || norm(a.name).includes(t)).slice(0, 8);
    const exact = all.find(a => norm(a.name) === t);
    list.replaceChildren(...hits.map(a => h('button', { class: 'ar-row' + (exact === a ? ' on' : ''), onclick: () => { inp.value = a.name; onPick(a.name); draw(); } },
      h('b', null, a.name), h('span', { class: 'chip' }, `${a.n} song${a.n === 1 ? '' : 's'}`))),
      ...[inp.value.trim() && !exact ? h('button', { class: 'ar-row ar-new', onclick: () => onPick(cleanArtist(inp.value)) }, h('b', null, `+ New artist “${cleanArtist(inp.value)}”`)) : null].filter(Boolean));
  };
  inp.addEventListener('input', draw); draw();
  return { el: h('div', { class: 'ar-box' }, clearable(inp), list), input: inp };
}

// Artist box with the same drop-down as the Library's, for a song's own artist (v1.71.0, Muz): tap it for every artist,
// type to narrow the list, or type a new name. Picking one sends an ordinary input event, so callers listen to the box.
export function artistPicker(value = '') {
  const input = h('input', { class: 'ar-search-in', value, placeholder: 'Artist', 'aria-label': 'Artist', autocomplete: 'off', autocapitalize: 'words' });
  const pop = h('div', { class: 'ar-pop', hidden: true });
  const row = (name, n, cls = '') => h('button', { class: 'ar-row' + cls, onmousedown: e => e.preventDefault(), onclick: () => { input.value = name; input.dispatchEvent(new Event('input')); input.blur(); pop.hidden = true; } }, h('b', null, n == null ? `+ New artist “${name}”` : name), n == null ? null : h('span', { class: 'chip' }, String(n)));
  const draw = all => {
    const typed = cleanArtist(input.value), t = all ? '' : norm(typed), list = allArtists(), exact = list.find(a => norm(a.name) === norm(typed));
    const rows = list.filter(a => !t || norm(a.name).includes(t)).map(a => row(a.name, a.n, a === exact ? ' on' : ''));
    if (typed && !exact) rows.unshift(row(typed, null, ' ar-new'));
    pop.replaceChildren(...rows); pop.hidden = !rows.length;
  };
  input.addEventListener('focus', () => { input.select(); draw(true); });
  input.addEventListener('input', () => { if (document.activeElement === input) draw(false); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'Escape') { pop.hidden = true; input.blur(); } });
  input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) pop.hidden = true; }, 150));
  const ico = icon('person'); ico.classList.add('ar-ico');
  return { el: h('div', { class: 'ar-search ar-pick' }, ico, clearable(input), pop), input };
}

// The name popup: two fields, Song name and Artist. Changing the artist can change it for every song by that artist.
export function editSongName(song, onDone) {
  modal((box, close) => {
    const old = song.artist || '', others = old ? state.songs.filter(x => x !== song && x.artist === old).length : 0;
    let artist = old;
    const nameIn = h('input', { class: 'text-input', value: song.name, 'aria-label': 'Song name', autocapitalize: 'words' });
    const allBox = h('input', { type: 'checkbox', 'aria-label': 'Change for all' });
    const allRow = h('label', { class: 'ar-all', hidden: true }, allBox, h('span'));
    const ai = artistInput(old, a => { artist = a; ai.input.value = a; showAll(); });
    const showAll = () => {
      const now = cleanArtist(ai.input.value);
      allRow.hidden = !(old && others && now !== old);
      allRow.lastChild.textContent = now ? `Also change “${old}” to “${now}” on the other ${others} song${others === 1 ? '' : 's'} by them` : `Also remove “${old}” from the other ${others} song${others === 1 ? '' : 's'}`;
    };
    ai.input.addEventListener('input', showAll);
    const save = async () => {
      const n = nameIn.value.trim() || song.name, a = cleanArtist(ai.input.value);
      song.name = n; song.artist = a; await saveSong(song);
      let more = 0;
      if (allBox.checked && !allRow.hidden) for (const x of state.songs) if (x !== song && x.artist === old) { x.artist = a; await saveSong(x); more++; }
      sortSongs(); close(); toast(more ? `Saved. Artist changed on ${more + 1} songs.` : 'Saved'); onDone && onDone();
    };
    for (const el of [nameIn, ai.input]) el.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) save(); });
    box.append(actionHead('Song name and artist', close, h('button', { class: 'btn primary', onclick: save }, 'Save')),
      h('label', { class: 'ar-lab' }, 'Song name'), clearable(nameIn),
      h('button', { class: 'btn small ar-swap', onclick: () => { const n = nameIn.value; nameIn.value = ai.input.value; ai.input.value = n; artist = n; ai.input.dispatchEvent(new Event('input')); } }, '⇄ Swap song and artist'),
      h('label', { class: 'ar-lab' }, 'Artist'), h('p', { class: 'hint' }, 'Start typing: tap an artist you already have so the spelling matches, or add a new one.'),
      ai.el, allRow,
      h('div', { class: 'view-head' }, h('button', { class: 'btn', onclick: () => { close(); manageArtists(onDone); } }, 'Manage artists…')));
    setTimeout(() => { nameIn.focus(); nameIn.select(); }, 50);
  });
}
export const editArtist = editSongName;

// Select mode (Library and Setlists): one artist on every ticked song, picked from the list or typed; Undo (Muz, v1.63.0).
export function setArtistMany(songs, onDone) {
  songs = [...new Set(songs)].filter(Boolean);
  if (!songs.length) return;
  modal((box, close) => {
    const cur = [...new Set(songs.map(x => x.artist || ''))];
    let artist = cur.length === 1 ? cur[0] : '';
    const ai = artistInput(artist, a => { artist = a; ai.input.value = a; });
    const names = songs.slice(0, 6).map(x => x.name).join(', ') + (songs.length > 6 ? `, and ${songs.length - 6} more` : '');
    const save = async () => {
      const a = cleanArtist(ai.input.value);
      const undo = songs.map(x => [x, x.artist || '']);
      for (const x of songs) { x.artist = a; await saveSong(x); }
      sortSongs(); close(); onDone && onDone();
      toast(a ? `Artist “${a}” set on ${songs.length} song${songs.length === 1 ? '' : 's'}` : `Artist removed from ${songs.length} song${songs.length === 1 ? '' : 's'}`,
        { label: 'Undo', ms: 20000, fn: async () => { for (const [x, o] of undo) { x.artist = o; await saveSong(x); } sortSongs(); onDone && onDone(); toast('Put back'); } });
    };
    ai.input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) save(); });
    box.append(actionHead(`Set artist on ${songs.length} song${songs.length === 1 ? '' : 's'}`, close, h('button', { class: 'btn primary', onclick: save }, 'Save')),
      h('p', { class: 'hint' }, names + '.'),
      h('p', { class: 'hint' }, 'Start typing: tap an artist you already have so the spelling matches, or add a new one. Leave it empty to remove the artist.'),
      ai.el);
    setTimeout(() => { ai.input.focus(); ai.input.select(); }, 50);
  });
}

// Rename an artist on every song; renaming to an artist you already have merges them.
export function manageArtists(onDone) {
  modal((box, close) => {
    const search = h('input', { type: 'search', class: 'text-input', placeholder: 'Search artists', 'aria-label': 'Search artists' });
    const list = h('div', { class: 'list ar-manage' });
    const draw = () => {
      const t = norm(search.value), all = allArtists().filter(a => !t || norm(a.name).includes(t));
      list.replaceChildren(...all.map(a => h('div', { class: 'row ar-mrow' }, h('b', null, a.name), h('span', { class: 'chip' }, `${a.n} song${a.n === 1 ? '' : 's'}`),
        h('button', { class: 'btn small', onclick: () => renameArtist(a) }, icon('pencil'), 'Rename'))),
        ...(all.length ? [] : [h('div', { class: 'empty' }, 'No artists yet. Use “Tidy names…” or ⋯ on a song.')]));
    };
    const renameArtist = a => modal((b2, close2) => {
      let to = a.name;
      const ai = artistInput(a.name, v => { to = v; ai.input.value = v; note(); });
      const msg = h('p', { class: 'hint' });
      const note = () => { const v = cleanArtist(ai.input.value), hit = allArtists().find(x => x.name === v && x.name !== a.name);
        msg.textContent = hit ? `“${v}” already has ${hit.n} song${hit.n === 1 ? '' : 's'}: the two will be merged into one artist.` : `Changes the artist on all ${a.n} song${a.n === 1 ? '' : 's'}.`; };
      ai.input.addEventListener('input', note); note();
      b2.append(actionHead(`Rename “${a.name}”`, close2, h('button', { class: 'btn primary', onclick: async () => {
          const v = cleanArtist(ai.input.value); if (!v || v === a.name) { close2(); return; }
          const hit = state.songs.filter(x => x.artist === a.name);
          for (const x of hit) { x.artist = v; await saveSong(x); }
          close2(); draw(); onDone && onDone();
          toast(`“${a.name}” is now “${v}” on ${hit.length} song${hit.length === 1 ? '' : 's'}`, { label: 'Undo', ms: 15000, fn: async () => { for (const x of hit) { x.artist = a.name; await saveSong(x); } draw(); onDone && onDone(); } });
        } }, 'Save')), ai.el, msg);
      setTimeout(() => { ai.input.focus(); ai.input.select(); }, 50);
    });
    search.addEventListener('input', draw); draw();
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Manage artists'), h('button', { class: 'btn primary', onclick: close }, 'Done')),
      h('p', { class: 'hint' }, 'Rename an artist on all their songs. Renaming to an artist you already have merges the two.'), search, list);
  });
}

// Artist search box beside the song search: suggests artists as you type; picking one shows only their songs.
export function artistSearch(where, onChange) {
  const inp = h('input', { type: 'search', class: 'ar-search-in', placeholder: 'Artist', 'aria-label': 'Search by artist', autocomplete: 'off' });
  const pop = h('div', { class: 'ar-pop', hidden: true });
  const clear = h('button', { class: 'ar-clear', 'aria-label': 'Show all artists', hidden: true, onmousedown: e => e.preventDefault(), onclick: () => { const had = getArtistFilter(where); setArtistFilter(where, ''); sync(); if (had) onChange(); } }, '✕');
  const arIco = icon('person'); arIco.classList.add('ar-ico');
  const wrap = h('div', { class: 'ar-search' }, arIco, inp, clear, pop);
  const sync = () => { const a = getArtistFilter(where); inp.value = a ? artistLabel(a) : ''; wrap.classList.toggle('on', !!a); clear.hidden = !a; pop.hidden = true; };
  inp.addEventListener('input', () => { clear.hidden = !inp.value && !getArtistFilter(where); });
  const pick = a => { setArtistFilter(where, a); sync(); inp.blur(); onChange(); };
  const draw = () => {
    const t = norm(inp.value), all = allArtists(), none = state.songs.filter(x => !x.artist).length;
    const hits = all.filter(a => !t || norm(a.name).includes(t));   // every artist, scrolls (was the first 12 only, v1.62.0)
    pop.replaceChildren(...[...hits.map(a => h('button', { class: 'ar-row', onmousedown: e => e.preventDefault(), onclick: () => pick(a.name) }, h('b', null, a.name), h('span', { class: 'chip' }, String(a.n)))),
      !t && none ? h('button', { class: 'ar-row', onmousedown: e => e.preventDefault(), onclick: () => pick('\u0000none') }, h('b', null, 'No artist yet'), h('span', { class: 'chip' }, String(none))) : null,
      hits.length ? null : h('div', { class: 'ar-row ar-empty' }, 'No artist matches'),
      h('button', { class: 'ar-row ar-manage-btn', onmousedown: e => e.preventDefault(), onclick: () => { pop.hidden = true; manageArtists(onChange); } }, h('b', { class: 'ic-lbl' }, icon('pencil'), 'Manage artists…'))].filter(Boolean));
    pop.hidden = false;
  };
  inp.addEventListener('focus', () => { if (getArtistFilter(where)) inp.select(); draw(); });
  inp.addEventListener('input', draw);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { const f = pop.querySelector('.ar-row'); if (f && !f.classList.contains('ar-empty')) f.click(); } if (e.key === 'Escape') { sync(); inp.blur(); } });
  inp.addEventListener('blur', () => setTimeout(sync, 150));
  sync();
  return wrap;
}

// Review screen: every suggested change with a tick; nothing changes until "Apply".
// all: every song, not only those with a suggestion, so any song can be swapped or fixed here (v1.70.0).
export function tidyArtists(onDone, all = false) {
  let rows = state.songs.map(s => ({ s, g: suggest(s) })).filter(r => r.g);
  if (!state.songs.length) { toast('No songs yet'); return; }
  const none = !rows.length;
  if (all || none) rows = state.songs.map(s => ({ s, g: suggest(s) || { title: s.name, artist: s.artist || '', same: true } }));
  modal((box, close) => {
    // Column labels and "use new / keep" + "existing / new artist" markers on every row (Muz, v1.63.0).
    const artistCount = v => { const n = normA(v); return n ? state.songs.filter(o => o.artist && normA(o.artist) === n).length : 0; };
    const items = rows.map(r => {
      const tick = h('input', { type: 'checkbox', checked: !r.g.check && !r.g.same, 'aria-label': 'Use the new name for ' + r.s.name });
      const tickLab = h('span', { class: 'tidy-ticklab' });
      const t = h('input', { class: 'name-input', value: r.g.title, 'aria-label': 'New song name' });
      const a = h('input', { class: 'name-input', value: r.g.artist, 'aria-label': 'New artist', placeholder: 'Artist' });
      const aState = h('span', { class: 'tidy-astate' });
      const swap = h('button', { class: 'btn small tidy-swap', 'aria-label': 'Swap song and artist', title: 'Swap song and artist',
        onclick: e => { e.preventDefault(); [t.value, a.value] = [a.value, t.value]; tick.checked = true; mark(); upd(); } }, '⇄');
      const row = h('label', { class: 'tidy-row' + (r.g.check ? ' check' : '') + (r.g.swapped ? ' swapped' : '') },
        h('span', { class: 'tidy-tick' }, tick, tickLab),
        h('span', { class: 'tidy-old' }, h('span', { class: 'tidy-oldl' }, h('i', null, 'Song '), r.s.name), h('span', { class: 'tidy-oldl' }, h('i', null, 'Artist '), r.s.artist || '—')),
        swap, clearable(t), h('span', { class: 'tidy-acell' }, clearable(a), aState),
        r.g.check || r.g.swapped ? h('span', { class: 'chip tidy-flag' }, [r.g.swapped ? '⇄ song and artist swapped' : '', r.g.check ? 'check' + (r.g.swapped ? '' : ' artist') : ''].filter(Boolean).join(' · ')) : null);
      function mark() {
        tickLab.textContent = tick.checked ? 'Use new' : 'Keep';
        row.classList.toggle('off', !tick.checked);
        const v = cleanArtist(a.value), n = artistCount(v);
        aState.textContent = !v ? 'no artist' : n ? `existing artist · ${n} song${n === 1 ? '' : 's'}` : 'new artist';
        aState.className = 'tidy-astate ' + (!v ? '' : n ? 'old' : 'new');
      }
      if (r.g.same) for (const el of [t, a]) el.addEventListener('input', () => { tick.checked = true; mark(); upd(); });   // changed by hand: use it
      tick.addEventListener('change', mark); a.addEventListener('input', mark); mark();
      return { r, tick, t, a, row, mark };
    });
    const headRow = h('div', { class: 'tidy-row tidy-head' }, h('span', null, 'Tick'), h('span', { class: 'tidy-old' }, 'Now (existing)'), h('span', { class: 'tidy-hswap' }, ''), h('span', null, 'New song name'), h('span', null, 'New artist'));
    const count = h('b');
    function upd() { count.textContent = `${items.filter(i => i.tick.checked).length} of ${items.length} ticked`; }
    items.forEach(i => i.tick.addEventListener('change', upd)); upd();
    box.classList.add('tidy-modal');
    const apply = h('button', { class: 'btn primary', onclick: async () => {
      const undo = [];
      for (const i of items) if (i.tick.checked) {
        undo.push([i.r.s, i.r.s.name, i.r.s.artist || '']);
        i.r.s.name = i.t.value.trim() || i.r.s.name; i.r.s.artist = cleanArtist(i.a.value); await saveSong(i.r.s);
      }
      sortSongs(); close(); onDone && onDone();
      toast(`Updated ${undo.length} song${undo.length === 1 ? '' : 's'}`, { label: 'Undo', ms: 20000, fn: async () => {
        for (const [s, n, a] of undo) { s.name = n; s.artist = a; await saveSong(s); } sortSongs(); onDone && onDone(); toast('Put back');
      } });
    } }, 'Apply');
    box.append(actionHead('Tidy names & artists', close, apply),
      none ? h('p', null, 'Names and artists already look tidy. Here is every song, in case you want to swap or fix one.') : null,
      h('p', { class: 'hint' }, 'Now = the name and artist today. New = the suggestion (type to fix). “Use new” rows change, “Keep” rows don’t. Under each new artist: existing artist (already in your Library) or new artist. ⇄ swaps song and artist. “Check” rows start unticked. Nothing changes until you tap Apply.'),
      h('div', { class: 'tidy-list' }, headRow, ...items.map(i => i.row)),
      h('div', { class: 'view-head' }, count,
        h('button', { class: 'btn', onclick: () => { items.forEach(i => { i.tick.checked = true; i.mark(); }); upd(); } }, 'Tick all'),
        all || none ? null : h('button', { class: 'btn', onclick: () => { close(); tidyArtists(onDone, true); } }, 'Show every song')));
  });
}

// Artist filter for song lists (Library, Setlists library): big tiles, remembered per list.
const AKEY = where => 'mpt.artistFilter.' + where;
export const getArtistFilter = where => localStorage.getItem(AKEY(where)) || '';
export function setArtistFilter(where, a) { if (a) localStorage.setItem(AKEY(where), a); else localStorage.removeItem(AKEY(where)); }
export function pickArtistFilter(where, onChange) {
  modal((box, close) => {
    const search = h('input', { type: 'search', class: 'text-input', placeholder: 'Search artists', 'aria-label': 'Search artists' });
    const grid = h('div', { class: 'set-grid ar-grid' });
    const cur = getArtistFilter(where), none = state.songs.filter(s => !s.artist).length;
    const pick = a => { setArtistFilter(where, a); close(); onChange(); };
    const draw = () => {
      const t = norm(search.value);
      grid.replaceChildren(
        !t ? h('button', { class: 'set-tile' + (!cur ? ' cur' : ''), onclick: () => pick('') }, h('b', null, 'All artists'), h('span', { class: 'st-sub' }, `${state.songs.length} songs`)) : null,
        ...allArtists().filter(a => !t || norm(a.name).includes(t)).map(a => h('button', { class: 'set-tile' + (a.name === cur ? ' cur' : ''), onclick: () => pick(a.name) },
          h('b', null, a.name), h('span', { class: 'st-sub' }, `${a.n} song${a.n === 1 ? '' : 's'}`))),
        !t && none ? h('button', { class: 'set-tile' + (cur === '\u0000none' ? ' cur' : ''), onclick: () => pick('\u0000none') }, h('b', null, 'No artist yet'), h('span', { class: 'st-sub' }, `${none} songs`)) : null);
    };
    search.addEventListener('input', draw); draw();
    box.append(h('div', { class: 'modal-head' }, h('h2', null, 'Show songs by'), h('button', { class: 'btn', onclick: close }, 'Close')), search, grid);
  });
}
export const artistTest = where => { const a = getArtistFilter(where); return !a ? () => true : a === '\u0000none' ? s => !s.artist : s => s.artist === a; };
export const artistLabel = a => a === '\u0000none' ? 'No artist' : a;

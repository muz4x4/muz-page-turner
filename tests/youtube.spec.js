import { test, expect, openApp, restore, fixture } from './helpers.js';

// A pretend YouTube player: no internet, but the same calls and events the app uses.
const fakeYouTube = () => {
  window.players = [];
  window.YT = { Player: class {
    constructor(el, o) {
      this.ev = o.events; this.id = o.videoId; this.start = 0; this.st = 5; this.rate = 1;
      const f = document.createElement('iframe'); el.replaceWith(f); this.f = f;
      window.players.push(this);
      setTimeout(() => this.ev.onReady({}), window.slowYouTube || 0);
    }
    set(st) { this.st = st; this.ev.onStateChange && this.ev.onStateChange({ data: st }); }
    playVideo() { this.set(1); }
    pauseVideo() { if (this.st === 1 || this.st === 3) this.set(2); }
    loadVideoById(o) { this.id = o.videoId; this.t = this.start = o.startSeconds; this.st = -1; if (!window.stuckLoading) this.set(1); }
    cueVideoById(o) { this.id = o.videoId; this.start = o.startSeconds; this.t = 0; this.set(5); }
    seekTo(t) { this.t = t; }
    getPlayerState() { return this.st; }
    getCurrentTime() { return this.t || 0; }
    getDuration() { return 200; }
    setPlaybackRate(r) { this.rate = r; }
    getPlaybackRate() { return this.rate; }
    getAvailablePlaybackRates() { return [0.25, 0.5, 1, 2]; }
    destroy() { this.dead = true; this.st = 2; this.f.remove(); }
  } };
};

// Made-up set: A and B have a sheet and a video, C has a sheet only, D is a video only, E has both.
const V = { a: 'aaaaaaaaaaa', b: 'bbbbbbbbbbb', d: 'ddddddddddd', e: 'eeeeeeeeeee' };
function backup() {
  const b = JSON.parse(fixture('backup-v1.65.json'));
  const sheet = b.songs.find(s => s.id === 'song1'), video = b.songs.find(s => s.id === 'video1');
  const mk = (from, id, more) => ({ ...structuredClone(from), id, name: 'Tune ' + id.toUpperCase(), youtube: undefined, ytStart: undefined, ytRate: undefined, ...more });
  b.songs.push(mk(sheet, 'a', { youtube: V.a }), mk(sheet, 'b', { youtube: V.b, ytStart: 12, ytRate: 0.5 }), mk(sheet, 'c', {}),
    mk(video, 'd', { youtube: V.d }), mk(sheet, 'e', { youtube: V.e }));
  return JSON.stringify(b);
}
async function start(page, ids, { mini = true, open = true, slow = 0 } = {}) {
  await page.addInitScript(fakeYouTube);
  await page.addInitScript(ms => { window.slowYouTube = ms; }, slow);
  await openApp(page);
  await restore(page, backup());
  await page.evaluate(m => localStorage.setItem('mpt.ytMini', m ? '1' : '0'), mini);
  await page.evaluate(async i => { (await import('/js/play.js')).startPlay(i, { title: 'Example Set' }); }, ids);
  await expect(page.locator('.play canvas').first()).toBeVisible();
  if (!open) return;
  await page.locator('.play-bar .btn', { hasText: 'YouTube' }).click();
  if (!slow) await expect.poll(() => float(page)).toMatchObject({ id: V.a, st: 1 });
}
const float = page => page.evaluate(() => { const p = window.players[0]; return p && { id: p.id, st: p.st, start: p.start, rate: p.rate }; });
const press = async (page, key) => { await page.keyboard.press(key); await page.waitForTimeout(200); };
const nextSong = async page => { await press(page, 'ArrowRight'); await press(page, 'ArrowRight'); };   // every sheet here has 2 pages
const title = page => page.locator('.play .title');
const ended = page => page.evaluate(() => window.players.find(p => !p.dead && p.st === 1).set(0));
const playing = page => page.evaluate(() => window.players.filter(p => !p.dead && p.st === 1).map(p => p.id));

test('turning to the next song plays its video, and turning back returns to the last one', async ({ page }) => {
  await start(page, ['a', 'b']);
  await press(page, 'ArrowRight');
  expect(await float(page)).toMatchObject({ id: V.a, st: 1 });   // page 2 of the same song: the video carries on
  await press(page, 'ArrowRight');
  await expect(title(page)).toContainText('Tune B');
  expect(await float(page)).toEqual({ id: V.b, st: 1, start: 12, rate: 0.5 });   // its own start flag and speed
  await press(page, 'ArrowLeft');
  await expect(title(page)).toContainText('Tune A');
  expect(await float(page)).toMatchObject({ id: V.a, st: 1, rate: 1 });
});

test('a paused video stays paused on the next song, and keeps where that song was left', async ({ page }) => {
  await start(page, ['a', 'b', 'e']);
  await page.evaluate(() => { localStorage.setItem('mpt.ytFrom', 'resume'); localStorage.setItem('mpt.ytPos', JSON.stringify({ bbbbbbbbbbb: 90 })); });
  await page.locator('.yt-mplay').click();
  await nextSong(page);
  expect(await float(page)).toMatchObject({ id: V.b, st: 5, start: 90 });
  await nextSong(page);
  expect(await float(page)).toMatchObject({ id: V.e, st: 5 });
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mpt.ytPos')).bbbbbbbbbbb)).toBe(90);
});

test('a song with no video pauses Mini, then the next video plays', async ({ page }) => {
  await start(page, ['a', 'c', 'e']);
  await nextSong(page);
  await expect(title(page)).toContainText('Tune C');
  await expect(page.locator('.yt-novid')).toBeVisible();
  expect(await playing(page)).toEqual([]);
  await page.locator('.yt-mplay').click();   // nothing to play here
  expect(await playing(page)).toEqual([]);
  await nextSong(page);
  await expect(page.locator('.yt-novid')).toHaveCount(0);
  expect(await float(page)).toMatchObject({ id: V.e, st: 1 });
});

test('turning quickly while a video is still loading keeps the music going', async ({ page }) => {
  await start(page, ['a', 'b', 'e']);
  await page.evaluate(() => { window.stuckLoading = true; });
  await nextSong(page);
  await page.evaluate(() => { window.stuckLoading = false; });
  await nextSong(page);
  expect(await float(page)).toMatchObject({ id: V.e, st: 1 });
});

test('turning before YouTube has loaded plays the song on show', async ({ page }) => {
  await start(page, ['a', 'b'], { slow: 2500 });
  await expect.poll(() => page.evaluate(() => window.players.length)).toBe(1);
  await nextSong(page);
  await expect(title(page)).toContainText('Tune B');
  await expect.poll(() => float(page)).toMatchObject({ id: V.b, st: 1 });
});

test('a finished video turns the sheet only from Mini with Auto-next on', async ({ page }) => {
  await start(page, ['a', 'b', 'e']);
  await ended(page);
  await expect(title(page)).toContainText('Tune B');
  expect(await float(page)).toMatchObject({ id: V.b, st: 1 });
  await page.evaluate(() => localStorage.setItem('mpt.ytAuto', '0'));
  await ended(page);
  await page.waitForTimeout(200);
  await expect(title(page)).toContainText('Tune B');
  await page.evaluate(() => localStorage.setItem('mpt.ytAuto', '1'));
  await page.locator('.yt-minib').click();   // Big
  await page.locator('.yt-play').first().click();
  await ended(page);
  await page.waitForTimeout(200);
  await expect(title(page)).toContainText('Tune B');
  expect(await float(page)).toMatchObject({ id: V.b, st: 0 });
});

test('Next song in the big window turns the sheet with it', async ({ page }) => {
  await start(page, ['a', 'b'], { mini: false });
  await page.locator('.yt-win [aria-label="Next song"]').click();
  await expect(title(page)).toContainText('Tune B');
  expect(await float(page)).toMatchObject({ id: V.b, st: 1 });
});

test('a video-only song in the set never plays twice, and Mini comes back after it', async ({ page }) => {
  await start(page, ['a', 'd', 'e']);
  await nextSong(page);
  await expect(page.locator('.yt-win')).toBeHidden();
  await expect.poll(() => playing(page)).toEqual([V.d]);
  await ended(page);
  await expect(title(page)).toContainText('Tune E');
  await expect(page.locator('.yt-win')).toBeVisible();
  expect(await playing(page)).toEqual([V.e]);
});

test('a closed or never opened video stays out of the way', async ({ page }) => {
  await start(page, ['a', 'b', 'e'], { open: false });
  await nextSong(page);
  expect(await page.evaluate(() => window.players.length)).toBe(0);
  await page.locator('.play-bar .btn', { hasText: 'YouTube' }).click();
  await expect.poll(() => float(page)).toMatchObject({ id: V.b, st: 1 });
  await page.locator('.yt-win .rs-close').click();
  await nextSong(page);
  await expect(title(page)).toContainText('Tune E');
  await expect(page.locator('.yt-win')).toBeHidden();
  expect(await playing(page)).toEqual([]);
});

test('editing a song in Play leaves the floating video playing, and the set cannot move underneath', async ({ page }) => {
  await start(page, ['a', 'b'], { open: false });
  await page.locator('.play-exit').click();
  // play again through the app, so Edit Song is there
  await page.locator('#modeSw [data-m=full]').click();
  await page.locator('#playBtn').click();
  await page.locator('.modal .pick-row', { hasText: 'Whole library' }).click();
  await title(page).click();
  await page.locator('.modal .pick-row', { hasText: 'Tune A' }).click();
  await page.locator('.play-bar .btn', { hasText: 'YouTube' }).click();
  await expect.poll(() => playing(page)).toEqual([V.a]);
  await page.locator('.play-bar .edit-song-btn').click();
  await expect(page.locator('.play-edit .ed')).toBeVisible();
  await expect(page.locator('.yt-win')).toBeVisible();
  expect(await playing(page)).toEqual([V.a]);
  await ended(page);   // Mini with Auto-next on would normally turn the sheet
  await page.locator('.play-edit').getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.play-edit')).toHaveCount(0);
  await expect(title(page)).toContainText('Tune A');
  await nextSong(page);
  await expect(title(page)).toContainText('Tune B');
});

for (const mini of [true, false]) test(`leaving the set closes the video (${mini ? 'Mini' : 'big window'}) and keeps its place`, async ({ page }) => {
  await start(page, ['a', 'b'], { mini });
  await page.evaluate(() => { window.players[0].t = 60; });
  await page.locator('.play-exit').click();
  await expect(page.locator('.play')).toHaveCount(0);
  await expect(page.locator('.yt-win')).toBeHidden();
  expect(await playing(page)).toEqual([]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('mpt.ytPos')).aaaaaaaaaaa)).toBe(60);
});

test('the player shows the main buttons, and More buttons adds the rest and is remembered', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('mpt.ytl2.float.p', '{"tv":4,"size":0.6,"groups":{"A":{"hidden":true,"mode":"spread"}}}'));   // a layout saved with the old Arrange window
  await start(page, ['a', 'b'], { mini: false });
  const win = page.locator('.yt-win'), b = name => win.getByRole('button', { name, exact: true });
  for (const n of ['Pause', 'Back 5 seconds', 'Back 10 seconds', 'Forward 10 seconds', 'Set the start here', 'Slower', 'Next song']) await expect(b(n)).toBeVisible();
  for (const n of ['Back 1 seconds', 'Ads?']) await expect(b(n)).toBeHidden();
  await page.evaluate(() => { window.players[0].t = 60; });
  await b('Back 5 seconds').click();
  expect(await page.evaluate(() => window.players[0].t)).toBe(55);
  await b('More buttons').click();
  for (const n of ['Back 1 seconds', 'Ads?', 'Back 5 seconds', 'Next song']) await expect(b(n)).toBeVisible();
  await page.reload();
  expect(await page.evaluate(() => [localStorage.getItem('mpt.ytMore'), !!localStorage.getItem('mpt.ytl2.float.p')])).toEqual(['1', true]);
});

test('the tap that opens a video song starts it, and the pedal does not start one by surprise', async ({ page }) => {
  await page.addInitScript(fakeYouTube);
  await openApp(page);
  await restore(page, backup());
  await page.locator('.song-row', { hasText: 'Tune D' }).locator('.name-play').click();
  await expect.poll(() => playing(page)).toEqual([V.d]);
  await page.locator('.play-exit').click();
  // from a sheet, the pedal reaches a video without starting it
  await page.evaluate(async () => { (await import('/js/play.js')).startPlay(['c', 'd'], { title: 'Example Set' }); });
  await expect(page.locator('.play canvas').first()).toBeVisible();
  await page.waitForTimeout(200);
  await nextSong(page);
  await expect(title(page)).toHaveText('Tune D');
  await page.waitForTimeout(300);
  expect(await playing(page)).toEqual([]);
  // tapping its name in the list beside the video does start it
  await page.locator('.pv-item', { hasText: 'Tune D' }).click();
  await expect.poll(() => playing(page)).toEqual([V.d]);
});

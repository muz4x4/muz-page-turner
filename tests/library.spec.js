import { test, expect, openApp, restore, fixture } from './helpers.js';

// The simpler Library and Sets screens (v1.70.0).
const row = (page, name) => page.locator('.song-row', { hasText: name });
const songs = page => page.locator('.song-row .name-play').allInnerTexts();
async function open(page, change = () => {}) {
  await openApp(page);
  const d = JSON.parse(fixture('backup-v1.65.json'));
  change(d);
  await restore(page, JSON.stringify(d));
}

test('Library: one add button with every way in, three filters, and rename under ⋯', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('mpt.songFilter.library', 'noyt'));   // a filter that is gone: show everything
  await open(page);
  expect(await songs(page)).toHaveLength(3);
  await page.getByRole('button', { name: '+ Add songs' }).click();
  await expect(page.locator('.add-tile b')).toHaveText(['From YouTube', 'From The Pints', 'Paste chords', 'PDFs from Files']);
  await page.locator('.modal').getByRole('button', { name: 'Close' }).click();

  const chip = t => page.locator('.sf-chip', { hasText: t });
  await expect(page.locator('.sf-chip')).toHaveCount(3);
  await chip('Videos').click();
  expect((await songs(page)).join()).toBe('Example Video');
  await chip('Sheets').click();
  expect(await songs(page)).toHaveLength(2);
  await chip('All').click();

  // only the standard sheet has a label
  await expect(page.locator('.song-row .sheet-kind:visible')).toHaveText(['Standard']);
  await expect(row(page, 'Example Song Two').locator('.sheet-kind:visible')).toHaveCount(1);

  await row(page, 'Example Video').getByRole('button', { name: /^More for/ }).click();
  await page.locator('.modal').getByRole('button', { name: 'Song name and artist' }).click();
  await expect(page.locator('.modal input').first()).toHaveValue('Example Video');
});

const sets = page => page.locator('.tabbar [data-view=setlists]').click();
const inSet = page => page.locator('.sl-row:not(.sl-pick) .nm-play').allInnerTexts();
const more = async (page, item) => { await page.getByRole('button', { name: 'More for this set' }).click(); await page.locator('.modal').getByRole('button', { name: item }).click(); };

test('Sets: send, import, copy, move, merge and delete are under one ⋯', async ({ page }) => {
  await open(page);
  await sets(page);
  await page.getByRole('button', { name: 'More for this set' }).click();
  await expect(page.locator('.menu-list .btn')).toHaveText(['Send to a friend…', 'Import a set or gig…', 'Copy to another gig…', 'Move to another gig…', 'Merge into another set…', 'Delete set']);
  await page.locator('.modal').getByRole('button', { name: 'Close' }).click();
  await more(page, 'Copy to another gig…');
  await expect(page.locator('.modal h2')).toContainText('Copy “Example Set” to');
  await page.locator('.modal').getByRole('button', { name: 'Cancel' }).click();
  await more(page, 'Delete set');
  await page.locator('.modal').getByRole('button', { name: 'Cancel' }).click();
  expect(await inSet(page)).toHaveLength(2);
  await more(page, 'Delete set');
  await page.locator('.modal').getByRole('button', { name: 'Delete set' }).click();
  await expect(page.locator('.sl-row')).toHaveCount(0);
  await page.locator('.tabbar [data-view=library]').click();
  expect(await songs(page)).toHaveLength(3);   // the songs stay
});

test('taking a song out of a set can be undone', async ({ page }) => {
  await open(page);
  await sets(page);
  const before = await inSet(page);
  await page.getByRole('button', { name: 'Take Example Song One out of this set' }).click();
  await expect.poll(() => inSet(page)).toHaveLength(before.length - 1);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => inSet(page)).toEqual(before);
  await page.reload();
  await sets(page);
  expect(await inSet(page)).toEqual(before);
});

test('adding a song that is already in the set asks first', async ({ page }) => {
  await open(page);
  await sets(page);
  const before = await inSet(page), plus = page.locator('.lib-row', { hasText: 'Example Song One' }).getByRole('button', { name: 'Add to' });
  await plus.click();
  await expect(page.locator('.modal')).toContainText('Already in this set. Add again?');
  await page.locator('.modal').getByRole('button', { name: 'Cancel' }).click();
  expect(await inSet(page)).toEqual(before);
  await plus.click();
  await page.locator('.modal').getByRole('button', { name: 'Add again' }).click();
  await expect.poll(() => inSet(page)).toHaveLength(before.length + 1);
  await page.locator('.lib-row', { hasText: 'Example Video' }).getByRole('button', { name: 'Add to' }).click();   // a new song: no question
  await expect.poll(() => inSet(page)).toHaveLength(before.length + 2);
});

test('a gig with no sets has a “+ New set” button', async ({ page }) => {
  await open(page, d => { d.setlists = d.setlists.filter(x => x.kind === 'gig'); });
  await sets(page);
  await page.locator('.empty').getByRole('button', { name: '+ New set' }).click();
  await expect(page.locator('.sl-name')).toHaveValue('Set 1');
  await expect(page.locator('.lib-row')).toHaveCount(3);
});

test('the main button is top right beside Cancel, and Cancel changes nothing', async ({ page }) => {
  await open(page);
  const top = async name => {
    const box = await page.locator('.modal').last().boundingBox(), b = await page.locator('.modal-head').last().getByRole('button', { name, exact: true }).boundingBox();
    expect(b.y - box.y).toBeLessThan(60); expect(box.x + box.width - b.x - b.width).toBeLessThan(40);
  };
  await row(page, 'Example Video').getByRole('button', { name: /^More for/ }).click();
  await page.locator('.modal').getByRole('button', { name: 'Song name and artist' }).click();
  await top('Save');
  await page.locator('.modal input').first().fill('Something else');
  await page.locator('.modal').getByRole('button', { name: 'Cancel' }).click();
  await expect(row(page, 'Example Video')).toHaveCount(1);
  await page.getByRole('button', { name: '+ Add songs' }).click();
  await page.locator('.add-tile', { hasText: 'From YouTube' }).click();
  await top('Add');
  await page.locator('.modal').getByRole('button', { name: 'Cancel' }).click();
  await sets(page);
  await page.getByText('Change gig').click();
  await page.getByRole('button', { name: /New practice gig/ }).click();
  await top('Create');
});

test('one name for each thing: Sets, My usual sets and Video note, with the stored names untouched', async ({ page }) => {
  await open(page);
  await expect(page.locator('.tabbar button')).toHaveText(['Library', 'Sets', 'Settings', 'Help']);
  await expect(row(page, 'Example Video').locator('.edit-song-btn')).toHaveText('Video note');
  await expect(row(page, 'Example Song One').locator('.edit-song-btn')).toHaveText('Edit Song');
  await row(page, 'Example Video').locator('.edit-song-btn').click();
  await expect(page.locator('.modal h2')).toHaveText('Video note · Example Video');
  await page.locator('.modal').getByRole('button', { name: 'Done' }).click();
  await sets(page);
  await expect(page.locator('.gig-name')).toContainText('My usual sets');
  // renaming the date only must not write the new wording into the saved gig: old versions look for the old one
  await page.getByText('Change gig').click();
  await page.getByRole('button', { name: 'More for My usual sets' }).click();
  await page.locator('.modal').getByRole('button', { name: 'Rename, date or Practice' }).click();
  await page.locator('.modal').last().getByRole('button', { name: 'Save' }).click();
  const names = await page.evaluate(async () => { const { db } = await import('/js/db.js'); return (await db.getAll('setlists')).filter(x => x.base).map(x => x.name); });
  expect(names).toEqual(['Basic Set']);
  for (const v of ['library', 'setlists', 'settings']) { await page.evaluate(() => document.querySelectorAll('.modal-back').forEach(m => m.remove())); await page.locator(`.tabbar [data-view=${v}]`).click(); await expect(page.locator('main')).not.toContainText(/setlist|basic set/i); }
});

test('Simple hides Restore and Delete everything, and Full brings them back', async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.setItem('mpt.uiMode', 'simple'));
  await page.reload();
  await page.locator('.tabbar [data-view=settings]').click();
  const b = name => page.locator('main').getByRole('button', { name });
  await expect(b('Save backup file to this')).toBeVisible();
  await expect(b(/Restore/)).toHaveCount(0);
  await expect(b('Delete everything')).toHaveCount(0);
  await sets(page);
  await expect(b(/More for this set|out of this set/)).toHaveCount(0);
  await page.locator('#modeSw').getByRole('button', { name: 'Full' }).click();
  await page.locator('.tabbar [data-view=settings]').click();
  await expect(b(/Restore/)).toHaveCount(2);
  await expect(b('Delete everything')).toHaveCount(1);
});

test('song and artist are swapped in Tidy names, for any song, with Undo', async ({ page }) => {
  await open(page, d => { Object.assign(d.songs.find(s => s.id === 'song2'), { name: 'Zed Made Up', artist: 'Quiet Tune' }); });
  await page.locator('.sel-icon').first().click();
  await expect(page.getByRole('button', { name: /Swap/ })).toHaveCount(0);   // no second Swap button in Select
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator('.tidy-btn').click();
  if (await page.getByRole('button', { name: 'Show every song' }).count()) await page.getByRole('button', { name: 'Show every song' }).click();
  const r = page.locator('.tidy-row', { hasText: 'Zed Made Up' });
  await expect(r.getByRole('checkbox')).not.toBeChecked();   // nothing changes unless you say so
  await r.getByRole('button', { name: 'Swap song and artist' }).click();
  await expect(r.getByRole('checkbox')).toBeChecked();
  await page.locator('.modal').getByRole('button', { name: 'Apply' }).click();
  await expect(row(page, 'Quiet Tune').locator('.name-play')).toHaveText('Quiet Tune - Zed Made Up');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(row(page, 'Quiet Tune').locator('.name-play')).toHaveText('Zed Made Up - Quiet Tune');
});

test('Simple Library: Sheets and Videos can be picked, the same as Full (v1.71.0)', async ({ page }) => {
  await open(page);
  await page.evaluate(() => localStorage.setItem('mpt.uiMode', 'simple'));
  await page.reload();
  await expect(page.locator('body')).toHaveClass(/simple/);
  await expect(page.locator('.sf-chip:visible')).toHaveCount(3);
  await page.locator('.sf-chip', { hasText: 'Videos' }).click();
  expect((await songs(page)).join()).toBe('Example Video');
  await page.locator('.sf-chip', { hasText: 'Sheets' }).click();
  expect(await songs(page)).toHaveLength(2);
  await page.locator('.sf-chip', { hasText: 'All' }).click();
  expect(await songs(page)).toHaveLength(3);
  // still nothing that adds or changes a song
  await expect(page.getByRole('button', { name: '+ Add songs' })).toBeHidden();
  await expect(page.locator('.song-row .edit-song-btn:visible')).toHaveCount(0);
});

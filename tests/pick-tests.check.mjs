// Checks tools/pick-tests.mjs. Run: node --test tests/pick-tests.check.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { pick } from '../tools/pick-tests.mjs';

const names = readdirSync(new URL('.', import.meta.url)).filter(f => f.endsWith('.spec.js')).map(f => f.replace('.spec.js', ''));
const specs = Object.fromEntries(names.map(n => [n, '']));
const run = (changed, version = [], s = specs) => pick(changed, f => version.includes(f), s);
const CORE = ['backup', 'offline', 'saving', 'stage', 'update'];

test('files that hold songs, or open and update the app, get every test', () => {
  for (const f of ['js/app.js', 'js/db.js', 'js/store.js', 'js/backup.js', 'js/backupstate.js', 'js/sync.js', 'js/drive.js', 'js/send.js',
    'js/gigs.js', 'js/standard.js', 'js/ui.js', 'index.html', 'sw.js', 'vendor/pdfjs/pdf.mjs', 'tools/build-sw.mjs', 'tools/pick-tests.mjs',
    '.github/workflows/tests.yml', 'tests/helpers.js', 'tests/fixtures/backup-v1.65.json'])
    assert.deepEqual(run(['js/youtube.js', f]).chosen, names, f);
});
test('a file nobody has listed, or a deleted test, gets every test', () => {
  for (const f of ['js/brand-new.js', 'something.txt', 'tests/gone.spec.js']) assert.deepEqual(run([f]).chosen, names, f);
});
test('a version bump and Help add nothing to the core tests', () => {
  assert.deepEqual(run(['js/app.js', 'sw.js', 'sw-files.js', 'HELP.md', 'js/help.js', 'help/play.jpg'], ['js/app.js', 'sw.js']).chosen.sort(),
    [...new Set([...CORE, ...run([]).chosen])].sort());
  for (const c of CORE) assert.ok(run([]).chosen.includes(c), c);
});
test('a touched area adds its tests, a changed test and tests that name the file', () => {
  const got = run(['js/youtube.js', 'tests/chords.spec.js'], [], { ...specs, zoom: "import('/js/youtube.js')" });
  assert.equal(got.big.length, 0);
  for (const n of ['youtube', 'phone', 'chords', 'zoom', ...CORE]) assert.ok(got.chosen.includes(n), n);
  assert.ok(!got.chosen.includes('repeats'));
});
test('a new test in no list always runs', () => {
  assert.ok(run(['js/youtube.js'], [], { ...specs, 'brand-new': '' }).chosen.includes('brand-new'));
});

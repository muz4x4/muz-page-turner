import { test, expect, openApp } from './helpers.js';

const FOLDER = 'application/vnd.google-apps.folder', DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

// A small pretend Google Drive. It records every request that could change something.
async function fakeDrive(page) {
  const files = [
    { id: 'pints', name: 'The Pints', mimeType: FOLDER, parents: ['shared'] },
    { id: 'pints-lists', name: 'Play Lists', mimeType: FOLDER, parents: ['pints'] },
    { id: 'pints-song', name: 'Example.docx', mimeType: DOCX, parents: ['pints'] },
    { id: 'pints-run', name: 'Run.docx', mimeType: DOCX, parents: ['pints-lists'] },
  ];
  const changes = []; let n = 0;
  const add = f => { files.push(f); return f; };
  const match = (f, q) => {
    if (q.includes("'me' in owners") && f.parents[0].startsWith('shared')) return false;
    const name = /name = '([^']*)'/.exec(q), has = /name contains '([^']*)'/.exec(q);
    if (name && f.name !== name[1]) return false;
    if (has && !f.name.toLowerCase().includes(has[1].toLowerCase())) return false;
    const types = [...q.matchAll(/mimeType = '([^']*)'/g)].map(m => m[1]);
    if (types.length && !types.includes(f.mimeType)) return false;
    const parents = [...q.matchAll(/'([^']*)' in parents/g)].map(m => m[1]);
    return !parents.length || parents.some(p => f.parents.includes(p));
  };
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': '*' };
  await page.route('https://www.googleapis.com/**', async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    const json = b => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(b) });
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const [, id, action] = /\/files\/?([^/]*)\/?([^/]*)$/.exec(url.pathname) || [];
    if (method === 'GET') {
      if (url.pathname.endsWith('/about')) return json({ storageQuota: { limit: '15000000000', usage: '1000' } });
      if (!id) return json({ files: files.filter(f => match(f, url.searchParams.get('q') || '')) });
      return route.fulfill({ status: 200, headers: cors, contentType: 'application/pdf', body: '%PDF-1.4 pretend' });
    }
    const body = (req.postDataBuffer() || '').toString(), meta = /\{[\s\S]*?"parents":\["([^"]*)"\]/.exec(body);
    const change = { method, id, action, parent: meta ? meta[1] : null, add: url.searchParams.get('addParents') };
    changes.push(change);
    if (method === 'POST') {
      const nameM = /"name":"([^"]*)"/.exec(body), typeM = /"mimeType":"([^"]*)"/.exec(body);
      return json(add({ id: 'own' + ++n, name: nameM ? nameM[1] : 'x', mimeType: typeM ? typeM[1] : '', parents: [change.parent || 'unknown'] }));
    }
    if (method === 'DELETE') { files.splice(files.findIndex(f => f.id === id), 1); return route.fulfill({ status: 204, headers: cors }); }
    return json({ id });
  });
  await page.addInitScript(() => {
    localStorage.setItem('mpt.googleToken', JSON.stringify({ accessToken: 'pretend', expiresAt: Date.now() + 3600e3 }));
    // Safari's engine hides uploaded files (Blobs) from the test tool, so send the same bytes in a form it can see.
    const realFetch = window.fetch;
    window.fetch = async (url, o) => realFetch(url, o && o.body instanceof Blob ? { ...o, body: await o.body.arrayBuffer() } : o);
  });
  return { files, changes };
}

// The only request allowed to name a Pints file is "copy", which reads it and makes a new file elsewhere.
function expectPintsUntouched({ files, changes }) {
  for (const c of changes) {
    if (c.id.startsWith('pints')) expect(c, 'a change aimed at The Pints').toMatchObject({ method: 'POST', action: 'copy' });
    if (c.method === 'POST') expect(c.parent, 'every new file says which folder it goes in').toBeTruthy();
    for (const p of [c.parent, c.add]) if (p) expect(p, 'a new file put in The Pints').not.toMatch(/^pints/);
  }
  expect(files.filter(f => f.id.startsWith('pints'))).toHaveLength(4);
}

test('importing from The Pints never changes it', async ({ page }) => {
  const drive = await fakeDrive(page);
  await openApp(page);
  const r = await page.evaluate(async () => {
    const d = await import('/js/drive.js');
    const found = await d.searchPints('example'), lists = await d.listPlaylists();
    const pdf = await d.convertToPdf(found[0]);
    return { found: found.map(f => f.name), lists: lists.files.map(f => f.name), bytes: pdf.byteLength };
  });
  expect(r.found).toEqual(['Example.docx']);
  expect(r.lists).toEqual(['Run.docx']);
  expect(r.bytes).toBeGreaterThan(0);
  expect(drive.changes.some(c => c.action === 'copy')).toBe(true);
  expect(drive.files.some(f => f.name.startsWith('TEMP')), 'the temporary copy is cleaned up').toBe(false);
  expectPintsUntouched(drive);
});

test('backing up only writes to the app’s own folder', async ({ page }) => {
  const drive = await fakeDrive(page);
  await openApp(page);
  await page.evaluate(async () => {
    const d = await import('/js/drive.js');
    await d.findPints();
    await d.backupToDrive('{"app":"muz-page-turner","songs":[]}', [{ name: 'Example', sig: 'a', bytes: new Uint8Array([1, 2, 3]) }]);
  });
  expect(drive.files.some(f => /^Muz Page Turner backup .*\.json$/.test(f.name))).toBe(true);
  expect(drive.files.some(f => f.name === 'Example.pdf')).toBe(true);
  expectPintsUntouched(drive);
});

test('the safety guard refuses to move files into or out of The Pints', async ({ page }) => {
  const drive = await fakeDrive(page);
  await openApp(page);
  const messages = await page.evaluate(async () => {
    const d = await import('/js/drive.js');
    await d.findPints();
    const own = (await d.listBackupFolders())[0].id, out = [];
    for (const [a, b] of [['pints', own], [own, 'pints'], ['someone-elses', own]]) {
      try { await d.moveBackups(a, b); out.push('ALLOWED'); } catch (e) { out.push(e.message); }
    }
    return out;
  });
  for (const m of messages) expect(m).toContain('Blocked');
  expectPintsUntouched(drive);
});

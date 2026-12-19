// Google Drive: search The Pints (read-only), convert .docx to PDF via a temporary
// Google Doc in Muz's OWN Drive, and back up to Muz's own Drive.
//
// SAFETY RULE: nothing in The Pints is ever changed. The only write calls in this
// file go through ownWrite(), which refuses any target that isn't a folder or
// temp file this app created in Muz's own Drive.

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly', // read/search The Pints
  'https://www.googleapis.com/auth/drive.file',     // only files this app creates
].join(' ');
const FOLDER = 'application/vnd.google-apps.folder';
const GDOC = 'application/vnd.google-apps.document';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const WORK_FOLDER_NAME = 'Muz Page Turner';
const BACKUP_FOLDER_NAME = 'Backups';
const PDF_FOLDER_NAME = 'Edited PDFs';

const LS = {
  client: 'mpt.googleClientId',
  token: 'mpt.googleToken',
  state: 'mpt.oauthState',
  pending: 'mpt.oauthPending',
  pints: 'mpt.pintsName',
};

// ids this app created in Muz's own Drive (folders + temp docs). Writes are only allowed here.
const ownIds = new Set();
// ids that belong to The Pints. Writes here are always refused.
const pintsIds = new Set();

// Muz's Google OAuth client ID (public, not a secret). Settings can override it.
const DEFAULT_CLIENT_ID = '571941040890-q8ouc0ecu4bm1g54psr2as89u4viha76.apps.googleusercontent.com';
export function getClientId() { return DEFAULT_CLIENT_ID; }
localStorage.removeItem(LS.client); // an old typed-in ID is no longer used
export function getPintsName() { return localStorage.getItem(LS.pints) || 'The Pints'; }
export function setPintsName(n) { localStorage.setItem(LS.pints, (n || '').trim() || 'The Pints'); }
export function isConfigured() { return /\.apps\.googleusercontent\.com$/.test(getClientId()); }

function getToken() {
  try {
    const t = JSON.parse(localStorage.getItem(LS.token));
    if (t && t.expiresAt > Date.now() + 60_000) return t.accessToken;
  } catch {}
  return null;
}
export function isSignedIn() { return !!getToken(); }
export function signOut() { localStorage.removeItem(LS.token); workFolderId = null; }

function redirectUri() { return location.origin + location.pathname; }

// Full-page redirect sign-in (works in Safari and in the Home Screen app).
export function signIn(pendingAction) {
  if (!isConfigured()) throw new Error('Google is not set up yet');
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  localStorage.setItem(LS.state, state);
  localStorage.setItem(LS.pending, JSON.stringify({ a: pendingAction || '', at: Date.now() }));
  const p = new URLSearchParams({
    client_id: getClientId(),
    redirect_uri: redirectUri(),
    response_type: 'token',
    scope: SCOPES,
    include_granted_scopes: 'true',
    state,
  });
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p);
}

// Call once at start-up. Returns the pending action name after a successful sign-in.
export function handleRedirect() {
  if (!location.hash || location.hash.length < 2) return null;
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.has('access_token') && !h.has('error')) return null;
  history.replaceState(null, '', location.pathname + location.search);
  const expected = localStorage.getItem(LS.state);
  localStorage.removeItem(LS.state);
  if (h.has('error')) return { error: h.get('error') };
  if (!expected || h.get('state') !== expected) return { error: 'Sign-in check failed, please try again' };
  localStorage.setItem(LS.token, JSON.stringify({
    accessToken: h.get('access_token'),
    expiresAt: Date.now() + (parseInt(h.get('expires_in'), 10) || 3600) * 1000,
  }));
  // The action you were doing before Google sign-in; ignored if that sign-in was started long ago.
  let pending = '';
  try { const p = JSON.parse(localStorage.getItem(LS.pending) || '{}'); if (p && p.a && Date.now() - p.at < 15 * 60 * 1000) pending = p.a; } catch {}
  localStorage.removeItem(LS.pending);
  return { pending };
}

export class NeedSignIn extends Error {}

async function call(url, opts = {}, as = 'json') {
  const token = getToken();
  if (!token) throw new NeedSignIn('Please connect Google Drive');
  const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } });
  if (res.status === 401) { signOut(); throw new NeedSignIn('Google sign-in expired, please connect again'); }
  if (!res.ok) {
    let msg = res.status + ' ' + res.statusText;
    try { const j = await res.json(); msg = (j.error && j.error.message) || msg; } catch {}
    const err = new Error(msg); err.status = res.status; throw err;
  }
  if (as === 'json') return res.status === 204 ? null : res.json();
  if (as === 'buffer') return res.arrayBuffer();
  return res;
}

const q = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const ALL = 'supportsAllDrives=true&includeItemsFromAllDrives=true';

async function list(query, fields = 'files(id,name,mimeType,modifiedTime,parents)', extra = '') {
  const out = [];
  let pageToken = '';
  do {
    const url = `${API}/files?${ALL}&corpora=allDrives&pageSize=200&q=${encodeURIComponent(query)}` +
      `&fields=${encodeURIComponent('nextPageToken,' + fields)}${extra}${pageToken ? '&pageToken=' + pageToken : ''}`;
    const r = await call(url);
    out.push(...r.files);
    pageToken = r.nextPageToken || '';
  } while (pageToken && out.length < 2000);
  return out;
}

// ---------------- The Pints (read-only) ----------------

let pintsFolders = null; // [ids], The Pints + its sub-folders
let pintsSubs = [];       // [{id, name}] sub-folders of The Pints

export async function findPints() {
  const name = getPintsName();
  const found = await list(`name = '${q(name)}' and mimeType = '${FOLDER}' and trashed = false`);
  if (!found.length) throw new Error(`Couldn't find a folder called "${name}" in your Google Drive`);
  const root = found[0];
  const ids = [root.id];
  pintsSubs = [];
  pintsIds.add(root.id);
  // include sub-folders (a few levels deep)
  let frontier = [root.id];
  for (let depth = 0; depth < 3 && frontier.length && ids.length < 60; depth++) {
    const next = [];
    for (let k = 0; k < frontier.length; k += 20) {
      const chunk = frontier.slice(k, k + 20);
      const subs = await list(`(${chunk.map(id => `'${id}' in parents`).join(' or ')}) and mimeType = '${FOLDER}' and trashed = false`);
      for (const s of subs) { if (!ids.includes(s.id)) { ids.push(s.id); next.push(s.id); pintsIds.add(s.id); pintsSubs.push({ id: s.id, name: s.name }); } }
    }
    frontier = next;
  }
  pintsFolders = ids;
  return { name: root.name, folders: ids.length };
}

export async function searchPints(term) {
  if (!pintsFolders) await findPints();
  const types = [DOCX, GDOC, 'application/msword', 'application/pdf'].map(t => `mimeType = '${t}'`).join(' or ');
  const results = [];
  for (let k = 0; k < pintsFolders.length; k += 20) {
    const chunk = pintsFolders.slice(k, k + 20);
    let query = `(${chunk.map(id => `'${id}' in parents`).join(' or ')}) and trashed = false and (${types})`;
    if (term && term.trim()) query += ` and name contains '${q(term.trim())}'`;
    results.push(...await list(query, 'files(id,name,mimeType,modifiedTime,parents)', '&orderBy=name'));
  }
  for (const f of results) pintsIds.add(f.id);
  results.sort((a, b) => a.name.localeCompare(b.name));
  return results;
}

// Files in The Pints' "Play Lists" folder (read only), for picking the Run Sheet.
export async function listPlaylists() {
  if (!pintsFolders) await findPints();
  const folder = pintsSubs.find(f => /^play\s*-?\s*lists?$/i.test(f.name.trim()));
  if (!folder) return null;
  const types = [DOCX, GDOC, 'application/msword', 'application/pdf'].map(t => `mimeType = '${t}'`).join(' or ');
  const files = await list(`'${folder.id}' in parents and trashed = false and (${types})`, 'files(id,name,mimeType,modifiedTime,parents)', '&orderBy=name');
  for (const f of files) pintsIds.add(f.id);
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { folder: folder.name, files };
}

// ---------------- Muz's own Drive (writes only here) ----------------

function ownWrite(targetId) {
  if (pintsIds.has(targetId)) throw new Error('Blocked: The Pints is read-only');
  if (!ownIds.has(targetId)) throw new Error('Blocked: not a file this app created in your own Drive');
}

async function ensureFolder(name, parentId) {
  const parentQ = parentId === 'root' ? `'root' in parents` : `'${parentId}' in parents`;
  const found = await list(`name = '${q(name)}' and mimeType = '${FOLDER}' and trashed = false and ${parentQ} and 'me' in owners`);
  if (found.length) { ownIds.add(found[0].id); return found[0].id; }
  if (parentId !== 'root') ownWrite(parentId);
  const r = await call(`${API}/files?supportsAllDrives=true&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER, parents: [parentId] }),
  });
  ownIds.add(r.id);
  return r.id;
}

let workFolderId = null;
const workFolder = async () => (workFolderId = workFolderId || await ensureFolder(WORK_FOLDER_NAME, 'root'));

function multipart(meta, data, mime) {
  const b = 'mpt' + Math.random().toString(36).slice(2);
  const body = new Blob([
    `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`, JSON.stringify(meta),
    `\r\n--${b}\r\nContent-Type: ${mime}\r\n\r\n`, data, `\r\n--${b}--`,
  ]);
  return { body, type: `multipart/related; boundary=${b}` };
}

// Google's simple multipart upload is meant for files of 5 MB or less; bigger ones (a backup with many songs)
// go up as a resumable upload: ask for an upload address, then send the file to it.
const BIG = 4 * 1024 * 1024;
async function uploadResumable(meta, blob, mime) {
  const token = getToken();
  if (!token) throw new NeedSignIn('Please connect Google Drive');
  const start = await fetch(`${UPLOAD}/files?uploadType=resumable&supportsAllDrives=true&fields=id,name`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(blob.size) },
    body: JSON.stringify(meta),
  });
  if (start.status === 401) { signOut(); throw new NeedSignIn('Google sign-in expired, please connect again'); }
  const where = start.headers.get('Location');
  if (!start.ok || !where) throw new Error('Google Drive did not accept the upload (' + start.status + ')');
  const res = await fetch(where, { method: 'PUT', headers: { 'Content-Type': mime }, body: blob });
  if (!res.ok) { let msg = res.status + ' ' + res.statusText; try { const j = await res.json(); msg = (j.error && j.error.message) || msg; } catch {} throw new Error(msg); }
  return res.json();
}

async function uploadNew(meta, data, mime) {
  for (const p of meta.parents) ownWrite(p);
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  if (blob.size > BIG) { const r = await uploadResumable(meta, blob, mime); ownIds.add(r.id); return r; }
  const m = multipart(meta, data, mime);
  const r = await call(`${UPLOAD}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name`, {
    method: 'POST', headers: { 'Content-Type': m.type }, body: m.body,
  });
  ownIds.add(r.id);
  return r;
}

async function deleteOwn(id) {
  ownWrite(id);
  if (pintsIds.has(id)) throw new Error('Blocked');
  await call(`${API}/files/${id}?supportsAllDrives=true`, { method: 'DELETE' }, 'raw');
  ownIds.delete(id);
}

// Convert one Pints file to PDF bytes. The Pints file is only READ.
export async function convertToPdf(file, onStep = () => {}) {
  if (file.mimeType === 'application/pdf') {
    onStep('Downloading PDF…');
    return call(`${API}/files/${file.id}?alt=media&supportsAllDrives=true`, {}, 'buffer');
  }
  if (file.mimeType === GDOC) {
    onStep('Google converts it to PDF…');
    return call(`${API}/files/${file.id}/export?mimeType=application/pdf`, {}, 'buffer');
  }
  const folder = await workFolder();
  onStep('Copying to your Drive…');
  let tempId = null;
  try {
    try {
      // files.copy reads The Pints file and creates a NEW Google Doc in Muz's own folder.
      const r = await call(`${API}/files/${file.id}/copy?supportsAllDrives=true&fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'TEMP ' + file.name, mimeType: GDOC, parents: [folder] }),
      });
      tempId = r.id;
      ownIds.add(tempId);
    } catch (e) {
      if (e instanceof NeedSignIn) throw e;
      // Fallback: download the .docx and upload it to Muz's own folder as a Google Doc.
      const bytes = await call(`${API}/files/${file.id}?alt=media&supportsAllDrives=true`, {}, 'buffer');
      const r = await uploadNew({ name: 'TEMP ' + file.name, mimeType: GDOC, parents: [folder] }, bytes, file.mimeType || DOCX);
      tempId = r.id;
    }
    onStep('Google converts it to PDF…');
    const pdf = await call(`${API}/files/${tempId}/export?mimeType=application/pdf`, {}, 'buffer');
    return pdf;
  } finally {
    if (tempId) { onStep('Deleting temp copy…'); try { await deleteOwn(tempId); } catch {} }
  }
}

// ---------------- Backup ----------------

export async function backupToDrive(backupJson, editedPdfs, onProgress = () => {}) {
  const work = await workFolder();
  const folder = await ensureFolder(BACKUP_FOLDER_NAME, work);
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.');
  onProgress('Uploading backup file…', 0);
  await uploadNew({ name: `Muz Page Turner backup ${stamp}.json`, parents: [folder], mimeType: 'application/json', appProperties: { mpt: 'backup' } },
    backupJson, 'application/json');
  await pruneBackups(folder);
  // The backup file above is complete from here on (Drive only creates a file once all of it has arrived).
  // If the PDFs-with-notes step stops part way, say so: the data backup itself is safe.
  let k = 0;
  if (editedPdfs && editedPdfs.length) try {
    const pdfFolder = await ensureFolder(PDF_FOLDER_NAME, work);
    const existing = await list(`'${pdfFolder}' in parents and trashed = false and mimeType = 'application/pdf'`, 'files(id,name)');
    for (k = 0; k < editedPdfs.length; k++) {
      const { name, bytes } = editedPdfs[k];
      onProgress(`Edited PDFs ${k + 1} of ${editedPdfs.length}`, (k + 1) / editedPdfs.length);
      const fname = name.replace(/[\\/]/g, '-') + '.pdf';
      const prev = existing.find(f => f.name === fname);
      if (prev) {
        ownIds.add(prev.id); // inside our own folder
        ownWrite(prev.id);
        await call(`${UPLOAD}/files/${prev.id}?uploadType=media&supportsAllDrives=true`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/pdf' }, body: bytes,
        });
      } else {
        await uploadNew({ name: fname, parents: [pdfFolder], mimeType: 'application/pdf' }, bytes, 'application/pdf');
      }
    }
  } catch (e) { e.dataSaved = true; e.pdfsDone = k; e.pdfsTotal = editedPdfs.length; throw e; }
  return `My Drive › ${WORK_FOLDER_NAME}`;
}

// Keep the newest KEEP_BACKUPS backup files; move older ones to the Drive bin (recoverable for 30 days).
// Only touches files in the app's own Backups folder that are the app's backup files.
const KEEP_BACKUPS = 10;
const BACKUP_NAME = /^Muz Page Turner backup \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.json$/;
async function pruneBackups(folder) {
  ownWrite(folder);
  const files = (await list(`'${folder}' in parents and trashed = false and 'me' in owners and mimeType = 'application/json'`,
    'files(id,name,createdTime)', '&orderBy=createdTime desc')).filter(f => BACKUP_NAME.test(f.name));
  for (const f of files.slice(KEEP_BACKUPS)) {
    ownIds.add(f.id); // a backup file inside the app's own folder
    ownWrite(f.id);
    try {
      await call(`${API}/files/${f.id}?supportsAllDrives=true`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }),
      });
    } catch (e) { if (e instanceof NeedSignIn) throw e; }
  }
}

export async function listDriveBackups() {
  const work = await workFolder();
  const folder = await ensureFolder(BACKUP_FOLDER_NAME, work);
  const files = await list(`'${folder}' in parents and trashed = false and name contains 'backup'`, 'files(id,name,createdTime,size)', '&orderBy=createdTime desc');
  return files;
}

export async function downloadDriveBackup(id) {
  const res = await call(`${API}/files/${id}?alt=media&supportsAllDrives=true`, {}, 'raw');
  return res.text();
}

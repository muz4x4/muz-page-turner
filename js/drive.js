// Google Drive: search the band's shared folder (read-only), convert .docx to PDF via a temporary
// Google Doc in Muz's OWN Drive, and back up to Muz's own Drive.
//
// SAFETY RULE: nothing in the band's folder is ever changed. The only write calls in this
// file go through ownWrite(), which refuses any target that isn't a folder or
// temp file this app created in Muz's own Drive.

import { deviceName, backupTags } from './sync.js';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const SCOPES = [
  'https://www.googleapis.com/auth/drive.readonly', // read/search the band's folder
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
  band: 'mpt.bandFolder',       // {id, name} of the band's shared folder, chosen on each device
  bkFolder: 'mpt.backupFolder', // {id, name} of the chosen backup folder; none = "Backups"
};

// ids this app created in Muz's own Drive (folders + temp docs). Writes are only allowed here.
const ownIds = new Set();
// ids that belong to the band's folder. Writes here are always refused.
const bandIds = new Set();

// Muz's Google OAuth client ID (public, not a secret). Settings can override it.
const DEFAULT_CLIENT_ID = '571941040890-q8ouc0ecu4bm1g54psr2as89u4viha76.apps.googleusercontent.com';
export function getClientId() { return DEFAULT_CLIENT_ID; }
localStorage.removeItem(LS.client); // an old typed-in ID is no longer used
const readFolder = key => { try { const f = JSON.parse(localStorage.getItem(key)); if (f && f.id && f.name) return f; } catch {} return null; };
export const bandFolder = () => readFolder(LS.band);
export function setBandFolder(f) { localStorage.setItem(LS.band, JSON.stringify({ id: f.id, name: f.name })); bandFolders = null; }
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

// Can Google be reached? navigator.onLine can wrongly say there is no internet, so ask Google itself.
// The answer can't be read from here, but getting one at all is enough.
export async function canReach() {
  try { await fetch('https://www.googleapis.com/generate_204', { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(5000) }); return true; }
  catch { return false; }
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

// Runs fn; if the signal says stop, whatever is being sent or read stops too (the backup's Stop button).
let stopSignal = null;
export async function stoppable(signal, fn) {
  stopSignal = signal;
  try { return await fn(); } finally { stopSignal = null; }
}

async function call(url, opts = {}, as = 'json') {
  const token = getToken();
  if (!token) throw new NeedSignIn('Please connect Google Drive');
  const res = await fetch(url, { signal: stopSignal, ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + token } });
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

// ---------------- The band's shared folder (read-only) ----------------

let bandFolders = null; // [ids], the band's folder + its sub-folders
let bandSubs = [];      // [{id, name}] its sub-folders

// Folders to choose the band's folder from, A-Z. The app's own folders are left out: backups must stay writable.
export async function listFolders(term) {
  const folders = `mimeType = '${FOLDER}' and trashed = false`;
  const own = new Set((await list(`name = '${WORK_FOLDER_NAME}' and ${folders} and 'me' in owners`)).map(f => f.id));
  const found = await list(folders + (term.trim() ? ` and name contains '${q(term.trim())}'` : ''), undefined, '&orderBy=name');
  return found.filter(f => !own.has(f.id) && !(f.parents || []).some(p => own.has(p)) && f.name !== PDF_FOLDER_NAME);
}

export async function findBand() {
  const root = bandFolder();
  if (!root) throw new Error('Choose your band’s folder first');
  const ids = [root.id];
  bandSubs = [];
  bandIds.add(root.id);
  // include sub-folders (a few levels deep)
  let frontier = [root.id];
  for (let depth = 0; depth < 3 && frontier.length && ids.length < 60; depth++) {
    const next = [];
    for (let k = 0; k < frontier.length; k += 20) {
      const chunk = frontier.slice(k, k + 20);
      const subs = await list(`(${chunk.map(id => `'${id}' in parents`).join(' or ')}) and mimeType = '${FOLDER}' and trashed = false`);
      for (const s of subs) { if (!ids.includes(s.id)) { ids.push(s.id); next.push(s.id); bandIds.add(s.id); bandSubs.push({ id: s.id, name: s.name }); } }
    }
    frontier = next;
  }
  bandFolders = ids;
}

export async function searchBand(term) {
  if (!bandFolders) await findBand();
  const types = [DOCX, GDOC, 'application/msword', 'application/pdf'].map(t => `mimeType = '${t}'`).join(' or ');
  const results = [];
  for (let k = 0; k < bandFolders.length; k += 20) {
    const chunk = bandFolders.slice(k, k + 20);
    let query = `(${chunk.map(id => `'${id}' in parents`).join(' or ')}) and trashed = false and (${types})`;
    if (term && term.trim()) query += ` and name contains '${q(term.trim())}'`;
    results.push(...await list(query, 'files(id,name,mimeType,modifiedTime,parents)', '&orderBy=name'));
  }
  for (const f of results) bandIds.add(f.id);
  results.sort((a, b) => a.name.localeCompare(b.name));
  return results;
}

// Files in the band's "Play Lists" folder (read only), for picking the Run Sheet.
export async function listPlaylists() {
  if (!bandFolders) await findBand();
  const folder = bandSubs.find(f => /^play\s*-?\s*lists?$/i.test(f.name.trim()));
  if (!folder) return null;
  const types = [DOCX, GDOC, 'application/msword', 'application/pdf'].map(t => `mimeType = '${t}'`).join(' or ');
  const files = await list(`'${folder.id}' in parents and trashed = false and (${types})`, 'files(id,name,mimeType,modifiedTime,parents)', '&orderBy=name');
  for (const f of files) bandIds.add(f.id);
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { folder: folder.name, files };
}

// ---------------- Muz's own Drive (writes only here) ----------------

function ownWrite(targetId) {
  if (bandIds.has(targetId)) throw new Error('Blocked: your band’s folder is read-only');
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
    method: 'POST', signal: stopSignal,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(blob.size) },
    body: JSON.stringify(meta),
  });
  if (start.status === 401) { signOut(); throw new NeedSignIn('Google sign-in expired, please connect again'); }
  const where = start.headers.get('Location');
  if (!start.ok || !where) throw new Error('Google Drive did not accept the upload (' + start.status + ')');
  const res = await fetch(where, { method: 'PUT', signal: stopSignal, headers: { 'Content-Type': mime }, body: blob });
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
  if (bandIds.has(id)) throw new Error('Blocked');
  await call(`${API}/files/${id}?supportsAllDrives=true`, { method: 'DELETE' }, 'raw');
  ownIds.delete(id);
}

// Convert one of the band's files to PDF bytes. The file is only READ.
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
      // files.copy reads the band's file and creates a NEW Google Doc in Muz's own folder.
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

// Backup folders all live inside My Drive › Muz Page Turner. "Backups" is the default;
// Muz can make more (new folders only, made by this app) and pick which one backups go to.
export const chosenBackupFolder = () => readFolder(LS.bkFolder);
export function backupFolderName() { const f = chosenBackupFolder(); return f ? f.name : BACKUP_FOLDER_NAME; }
export function backupFolderPath() { return `My Drive › ${WORK_FOLDER_NAME} › ${backupFolderName()}`; }
export function setBackupFolder(f) {
  if (f && !f.isDefault) localStorage.setItem(LS.bkFolder, JSON.stringify({ id: f.id, name: f.name }));
  else localStorage.removeItem(LS.bkFolder);
}

// Every backup folder: the default first, then the others A-Z, with how many backups each holds.
export async function listBackupFolders() {
  const work = await workFolder();
  const def = await ensureFolder(BACKUP_FOLDER_NAME, work);
  const found = await list(`'${work}' in parents and mimeType = '${FOLDER}' and trashed = false and 'me' in owners`, 'files(id,name)', '&orderBy=name');
  const out = [{ id: def, name: BACKUP_FOLDER_NAME, isDefault: true }];
  for (const f of found) {
    if (f.id === def || f.name === PDF_FOLDER_NAME || f.name === BACKUP_FOLDER_NAME) continue;
    ownIds.add(f.id); // inside the app's own folder
    out.push({ id: f.id, name: f.name });
  }
  await Promise.all(out.map(async f => {
    f.count = (await ownBackups(f.id)).length;
  }));
  const cur = chosenBackupFolder();
  if (cur && !out.some(f => f.id === cur.id)) setBackupFolder(null); // deleted in Drive: back to default
  return out;
}

const BAD_NAMES = new RegExp(`^(${PDF_FOLDER_NAME}|${BACKUP_FOLDER_NAME})$`, 'i');
export async function createBackupFolder(name) {
  name = String(name || '').replace(/[\\/]/g, '-').trim().slice(0, 60);
  if (!name) throw new Error('Type a folder name');
  if (BAD_NAMES.test(name)) throw new Error(`“${name}” is already used by the app`);
  const work = await workFolder();
  const have = await list(`'${work}' in parents and mimeType = '${FOLDER}' and trashed = false and name = '${q(name)}'`, 'files(id,name)');
  if (have.length) throw new Error(`There is already a folder called “${name}”`);
  const id = await ensureFolder(name, work);
  return { id, name, count: 0 };
}

// The app's own backup files in a folder: the standard name, or one Muz typed (tagged by the app when it made it).
async function ownBackups(folderId) {
  return (await list(`'${folderId}' in parents and trashed = false and 'me' in owners and mimeType = 'application/json'`, 'files(id,name,appProperties)'))
    .filter(x => BACKUP_NAME.test(x.name) || (x.appProperties && x.appProperties.mpt === 'backup'));
}

// Move the app's own backup files from one backup folder to another (both are the app's own folders).
export async function moveBackups(fromId, toId) {
  ownWrite(fromId); ownWrite(toId);
  const files = await ownBackups(fromId);
  for (const f of files) {
    ownIds.add(f.id); ownWrite(f.id);
    await call(`${API}/files/${f.id}?addParents=${toId}&removeParents=${fromId}&supportsAllDrives=true&fields=id`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
  }
  await pruneBackups(toId);
  return files.length;
}

// The folder backups go to now. Falls back to "Backups" if the chosen one has gone.
async function backupFolder() {
  const work = await workFolder();
  const cur = chosenBackupFolder();
  if (cur) {
    try {
      const f = await call(`${API}/files/${cur.id}?fields=id,name,trashed,parents&supportsAllDrives=true`);
      if (!f.trashed && (f.parents || []).includes(work)) { ownIds.add(f.id); return { work, folder: f.id, isDefault: false }; }
    } catch (e) { if (e instanceof NeedSignIn) throw e; }
    setBackupFolder(null);
  }
  return { work, folder: await ensureFolder(BACKUP_FOLDER_NAME, work), isDefault: true };
}

// "2026-12-20 06.57" in the iPad's own time zone (not UTC).
export function localStamp(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`;
}
// The device's name goes on the end (v1.46.0), so you can see which iPad or iPhone made each backup.
export const defaultBackupName = () => `Muz Page Turner backup ${localStamp()} - ${deviceName()}`;
export function cleanBackupName(n) {
  n = String(n || '').replace(/\.json$/i, '').replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 100);
  return (n || defaultBackupName()) + '.json';
}

// Google Drive space: { limit, usage, free } in bytes (limit null = unlimited).
export async function driveSpace() {
  const r = await call(`${API}/about?fields=storageQuota`);
  const q = r.storageQuota || {};
  const limit = q.limit ? +q.limit : null, usage = +(q.usage || 0);
  return { limit, usage, free: limit == null ? null : Math.max(0, limit - usage) };
}
export const fmtBytes = b => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
// green / yellow / red for the space left, given roughly how big a backup is.
export function spaceLevel(sp, need = 0) {
  if (!sp || sp.free == null) return { level: 'green', text: 'Google Drive space: no limit on this account.' };
  const left = `${fmtBytes(sp.free)} free of ${fmtBytes(sp.limit)}`;
  if (need && sp.free < need) return { level: 'red', text: `Google Drive is FULL for this backup: ${left}, the backup needs about ${fmtBytes(need)}. Free up space in Google Drive (or Google Photos / Gmail, which share it) first.` };
  if (sp.free < Math.max(need * 3, 500e6)) return { level: 'red', text: `Google Drive is almost full: ${left}. Free up space soon or backups will fail.` };
  if (sp.free < Math.max(2e9, sp.limit * 0.1)) return { level: 'yellow', text: `Google Drive space is getting low: ${left}.` };
  return { level: 'green', text: `Google Drive space: ${left}.` };
}

// saved: the backup file an earlier try already put in Drive (lastFile), so only the song PDFs are sent.
export async function backupToDrive(backupJson, editedPdfs, onProgress = () => {}, fileName, saved = null) {
  const { work, folder, isDefault } = await backupFolder();
  if (!saved) {
    // Check there is room first, so a full Drive gives a clear message instead of a half-done backup.
    const need = (backupJson.length || backupJson.size || 0);
    try {
      const sp = await driveSpace();
      if (sp.free != null && sp.free < need) { const e = new Error(spaceLevel(sp, need).text); e.noSpace = true; throw e; }
    } catch (e) { if (e.noSpace || e instanceof NeedSignIn) throw e; }
    onProgress('Uploading backup file…', 0);
    const up = await uploadNew({ name: cleanBackupName(fileName), parents: [folder], mimeType: 'application/json', appProperties: backupTags() },
      backupJson, 'application/json');
    // The standard name carries the time the file was saved, not when the window opened or the upload began.
    // The backup is already safe here, so a failed rename just leaves the start time in the name.
    const savedName = cleanBackupName(fileName);
    if (savedName !== up.name) try {
      ownWrite(up.id);
      await call(`${API}/files/${up.id}?supportsAllDrives=true&fields=id`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: savedName }),
      });
    } catch (e) { console.warn('Backup name', e); }
    backupToDrive.lastFile = { id: up.id, at: Date.now() };
    backupToDrive.lastMade = backupToDrive.lastNoted = 0;   // song PDFs sent, over all tries
    await pruneBackups(folder);
  }
  // The backup file above is complete from here on (Drive only creates a file once all of it has arrived).
  // If the song PDFs step stops part way, say so: the data backup itself is safe.
  // Only songs whose notes, banner, key or name changed since the last backup to this folder get a
  // new PDF (or ones missing in Drive). That is what makes backups quick.
  // Each PDF in Drive is tagged with the fingerprint of the song it was made from (v1.66.2), so a new
  // install or another device knows it is up to date. The list on this device covers PDFs without a tag.
  let k = 0;
  const sigKey = 'mpt.pdfSigs.' + folder;
  let sigs = {}; try { sigs = JSON.parse(localStorage.getItem(sigKey)) || {}; } catch {}
  if (editedPdfs && editedPdfs.length) try {
    // Default folder keeps the old place (Muz Page Turner › Edited PDFs); other folders get their own.
    const pdfFolder = await ensureFolder(PDF_FOLDER_NAME, isDefault ? work : folder);
    const existing = await list(`'${pdfFolder}' in parents and trashed = false and mimeType = 'application/pdf'`, 'files(id,name,appProperties)');
    for (k = 0; k < editedPdfs.length; k++) {
      const item = editedPdfs[k];
      const fname = item.name.replace(/[\\/]/g, '-') + '.pdf';
      const prev = existing.find(f => f.name === fname);
      const tag = prev && prev.appProperties && prev.appProperties.mptSig;
      if (prev && item.sig && (tag || sigs[fname]) === item.sig) continue;   // unchanged and already in Drive
      if (prev && !tag && item.oldSig && sigs[fname] === item.oldSig) { sigs[fname] = item.sig; localStorage.setItem(sigKey, JSON.stringify(sigs)); continue; }   // unchanged since a backup made before v1.54.0
      onProgress(`Song PDF${item.notes ? ' with notes' : ''}: ${item.name} (${k + 1} of ${editedPdfs.length})`, (k + 1) / editedPdfs.length);
      let bytes = item.bytes;
      if (!bytes) { try { bytes = await item.make(); } catch { continue; } }
      const tags = item.sig ? { appProperties: { mptSig: item.sig } } : {};
      if (prev) {
        ownIds.add(prev.id); // inside our own folder
        ownWrite(prev.id);
        const m = multipart(tags, bytes, 'application/pdf');
        await call(`${UPLOAD}/files/${prev.id}?uploadType=multipart&supportsAllDrives=true`, {
          method: 'PATCH', headers: { 'Content-Type': m.type }, body: m.body,
        });
      } else {
        await uploadNew({ name: fname, parents: [pdfFolder], mimeType: 'application/pdf', ...tags }, bytes, 'application/pdf');
      }
      backupToDrive.lastMade++; if (item.notes) backupToDrive.lastNoted++;
      if (item.sig) { sigs[fname] = item.sig; localStorage.setItem(sigKey, JSON.stringify(sigs)); }
    }
  } catch (e) { e.dataSaved = true; e.pdfsDone = k; e.pdfsTotal = editedPdfs.length; throw e; }
  return backupFolderPath();
}

// Keep the newest KEEP_BACKUPS backup files; move older ones to the Drive bin (recoverable for 30 days).
// Only touches files in the app's own Backups folder that are the app's backup files.
const KEEP_BACKUPS = 10;
const BACKUP_NAME = /^Muz Page Turner backup \d{4}-\d{2}-\d{2} \d{2}\.\d{2}( - [^\\/]{1,30})?\.json$/;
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

// Backups from every backup folder, newest first, each tagged with its folder name.
export async function listDriveBackups() {
  const folders = await listBackupFolders();
  const all = [];
  for (const f of folders) {
    const seen = new Set();
    for (const cond of [`name contains 'backup'`, `appProperties has { key='mpt' and value='backup' }`])
      for (const x of await list(`'${f.id}' in parents and trashed = false and ${cond}`, 'files(id,name,createdTime,size,appProperties)', '&orderBy=createdTime desc'))
        if (!seen.has(x.id)) { seen.add(x.id); all.push({ ...x, folder: f.name }); }
  }
  return all.sort((x, y) => String(y.createdTime).localeCompare(String(x.createdTime)));
}

export async function downloadDriveBackup(id) {
  const res = await call(`${API}/files/${id}?alt=media&supportsAllDrives=true`, {}, 'raw');
  return res.text();
}

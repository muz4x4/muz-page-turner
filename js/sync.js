// Backup sync between devices (v1.46.0): each Drive backup is tagged with the device that made it.
// When the app opens (online and connected to Google), it looks for a newer backup made on ANOTHER
// device and offers it. Nothing is ever restored or merged automatically.
const ID = 'mpt.deviceId', NAME = 'mpt.deviceName', BASE = 'mpt.syncBase', SKIP = 'mpt.syncSkip';

export function deviceId() {
  let id = localStorage.getItem(ID);
  if (!id) { id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); localStorage.setItem(ID, id); }
  return id;
}
export function guessDeviceName() {
  const ua = navigator.userAgent || '';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  return 'Computer';
}
export const deviceName = () => (localStorage.getItem(NAME) || guessDeviceName()).slice(0, 30);
export function setDeviceName(n) { n = String(n || '').replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 30); if (n) localStorage.setItem(NAME, n); else localStorage.removeItem(NAME); }
// Tags put on each backup file in Drive.
export const backupTags = () => ({ mpt: 'backup', dev: deviceId(), devName: deviceName() });

// The backup this device's data matches: the last one it made, or the last one restored onto it.
export function getBase() {
  try { const b = JSON.parse(localStorage.getItem(BASE) || 'null'); if (b && b.at) return b; } catch {}
  const last = Date.parse(localStorage.getItem('mpt.lastBackup') || '');
  return last ? { id: null, at: last } : null;
}
export function setBase(id, at) { localStorage.setItem(BASE, JSON.stringify({ id: id || null, at: typeof at === 'number' ? at : Date.parse(at) || Date.now() })); }
export const skip = id => localStorage.setItem(SKIP, id || '');
const skipped = () => localStorage.getItem(SKIP) || '';

// A backup in Drive that is newer than this device's data and was made on another device, or null.
// files: from drive.listDriveBackups() (newest first, with appProperties).
export function newerElsewhere(files, { ignoreSkip = false } = {}) {
  const top = (files || []).find(f => !(f.appProperties && f.appProperties.dev === deviceId()) && f.createdTime);
  if (!top) return null;
  const base = getBase(), at = Date.parse(top.createdTime);
  if (base && (top.id === base.id || at <= base.at + 2 * 60 * 1000)) return null;
  if (!ignoreSkip && skipped() === top.id) return null;
  const ap = top.appProperties || {};
  return { file: top, at, from: ap.devName || 'another device', tagged: !!ap.dev };
}

export function whenText(t) {
  const d = new Date(t), now = new Date();
  const time = d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');
  const same = (a, b) => a.toDateString() === b.toDateString();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (same(d, now)) return time;
  if (same(d, y)) return 'yesterday ' + time;
  return d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + time;
}

// Make a copy of a song's PDF with the stage notes baked in (for backup / sharing).
import { PDFDocument, StandardFonts, rgb, LineCapStyle } from '../vendor/pdf-lib/pdf-lib.esm.min.js';
import { loadPdfBytes } from './pdfrender.js';
import { bannerLayout, hasBanner, inkOn, TEXT_SIZES } from './annot.js';
import { songShift, targetKey, transposeChords } from './transpose.js';

function hex(c) {
  const h = c.replace('#', '');
  return rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);
}

// Standard PDF fonts only know Latin characters; swap anything else so export never fails.
function safeText(font, s) {
  let out = '';
  for (const ch of s) {
    try { font.encodeText(ch); out += ch; } catch { out += ch === '’' || ch === '‘' ? "'" : '?'; }
  }
  return out;
}

function strokePath(p, W, H) {
  if (p.length === 2) return `M ${p[0] * W} ${p[1] * H} L ${p[0] * W + 0.2} ${p[1] * H}`;
  let d = `M ${p[0] * W} ${p[1] * H}`;
  if (p.length === 4) return d + ` L ${p[2] * W} ${p[3] * H}`;
  for (let k = 2; k < p.length - 2; k += 2) {
    const mx = (p[k] + p[k + 2]) / 2, my = (p[k + 1] + p[k + 3]) / 2;
    d += ` Q ${p[k] * W} ${p[k + 1] * H} ${mx * W} ${my * H}`;
  }
  return d + ` L ${p[p.length - 2] * W} ${p[p.length - 1] * H}`;
}

export async function exportAnnotatedPdf(song) {
  const bytes = await loadPdfBytes(song.id);
  const doc = await PDFDocument.load(bytes.slice(0), { ignoreEncryption: true });
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  const shift = songShift(song);
  const fonts = shift ? { m: await doc.embedFont(StandardFonts.Courier), mb: await doc.embedFont(StandardFonts.CourierBold), s: await doc.embedFont(StandardFonts.Helvetica), sb: bold } : null;
  pages.forEach((page, i) => {
    const mb = page.getMediaBox();
    const W = mb.width, H = mb.height;
    // Transposed chords: white out the old chord name and write the new one.
    if (shift) for (const { ch, text } of transposeChords(song, i)) {
      const font = ch.mono ? (ch.b ? fonts.mb : fonts.m) : (ch.b ? fonts.sb : fonts.s);
      page.drawRectangle({ x: mb.x + ch.x - 1, y: mb.y + H - ch.by - ch.desc * ch.fs - 1, width: ch.w + 2, height: (ch.asc + ch.desc) * ch.fs + 2, color: rgb(1, 1, 1) });
      let size = ch.fs;
      const room = Math.max(ch.w, ch.room - ch.fs * 0.35), tw = font.widthOfTextAtSize(text, size);
      if (tw > room) size *= room / tw;
      page.drawText(safeText(font, text), { x: mb.x + ch.x, y: mb.y + H - ch.by, size, font, color: hex(ch.c || '#000000') });
    }
    if (hasBanner(song, i)) {
      // Make the page taller and put the banner in the new strip above the music.
      const L = bannerLayout({ banner: { ...song.banner, text: safeText(bold, song.banner.text) } }, W,
        (t, f) => bold.widthOfTextAtSize(t, f));
      const band = L.h + L.y * 2;
      page.setMediaBox(mb.x, mb.y, W, H + band);
      page.setCropBox(mb.x, mb.y, W, H + band);
      page.setTrimBox(mb.x, mb.y, W, H + band);
      page.setBleedBox(mb.x, mb.y, W, H + band);
      page.drawRectangle({ x: mb.x, y: mb.y + H, width: W, height: band, color: rgb(1, 1, 1) });
      const top = mb.y + H + band;
      page.drawRectangle({ x: mb.x + L.x, y: top - L.y - L.h, width: L.w, height: L.h, color: hex(L.color) });
      L.lines.forEach((line, k) => {
        page.drawText(line, { x: mb.x + L.x + L.padX, y: top - (L.y + L.padY + L.lineH * k + L.font * 0.95), size: L.font, font: bold, color: hex(inkOn(L.color)) });
      });
    }
    const a = song.ann && song.ann[i];
    if (!a) return;
    for (const st of a.strokes || []) {
      if (!st.p || st.p.length < 2) continue;
      page.drawSvgPath(strokePath(st.p, W, H), { x: mb.x, y: mb.y + H, borderColor: hex(st.c), borderWidth: Math.max(0.5, st.w * W), borderLineCap: LineCapStyle.Round });
    }
    for (const tb of a.texts || []) {
      const size = (tb.s || TEXT_SIZES.m) * W;
      const lines = safeText(bold, String(tb.t || '')).split('\n');
      lines.forEach((line, k) => {
        const x = mb.x + tb.x * W;
        // canvas draws with textBaseline 'top'; PDF text sits on the baseline
        const y = mb.y + H - (tb.y * H + k * size * 1.15) - size * 0.8;
        if (tb.halo !== false) {
          const o = size * 0.07;
          for (const [dx, dy] of [[o, 0], [-o, 0], [0, o], [0, -o], [o, o], [-o, -o], [o, -o], [-o, o]]) {
            page.drawText(line, { x: x + dx, y: y + dy, size, font: bold, color: rgb(1, 1, 1) });
          }
        }
        page.drawText(line, { x, y, size, font: bold, color: hex(tb.c) });
      });
    }
  });
  return doc.save();
}

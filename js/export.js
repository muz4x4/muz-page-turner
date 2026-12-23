// Make a copy of a song's PDF with the stage notes baked in (for backup / sharing).
import { PDFDocument, StandardFonts, rgb, degrees, LineCapStyle, drawSvgPath, drawObject, setGraphicsState, pushGraphicsState, popGraphicsState, concatTransformationMatrix } from '../vendor/pdf-lib/pdf-lib.esm.min.js';
import { loadPdfBytes, readyBanner, blankTop } from './pdfrender.js';
import { arrowShape, bannerLayout, bandFor, hasBanner, inkOn, TEXT_SIZES } from './annot.js';
import { beatLayout } from './beat.js';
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

// A scan saved sideways carries a “show me turned” mark (Rotate). Notes are placed on the page as it is seen, so the
// export draws in that seen space: W x H as shown, and m maps a point (right, up) on it to the page's own coordinates.
function seenSpace(page) {
  const media = page.getMediaBox(), crop = page.getCropBox();
  const x0 = Math.max(media.x, crop.x), y0 = Math.max(media.y, crop.y);
  const w = Math.min(media.x + media.width, crop.x + crop.width) - x0, h = Math.min(media.y + media.height, crop.y + crop.height) - y0;
  const turn = ((page.getRotation().angle % 360) + 360) % 360;
  if (turn === 90) return { W: h, H: w, m: [0, 1, -1, 0, x0 + w, y0] };
  if (turn === 180) return { W: w, H: h, m: [-1, 0, 0, -1, x0 + w, y0 + h] };
  if (turn === 270) return { W: h, H: w, m: [0, -1, 1, 0, x0, y0 + h] };
  return { W: w, H: h, m: [1, 0, 0, 1, x0, y0] };
}

export async function exportAnnotatedPdf(song) {
  const bytes = await loadPdfBytes(song.id);
  const doc = await PDFDocument.load(bytes.slice(0), { ignoreEncryption: true });
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) await readyBanner(song, i);
  const shift = songShift(song);
  const fonts = shift ? { m: await doc.embedFont(StandardFonts.Courier), mb: await doc.embedFont(StandardFonts.CourierBold), s: await doc.embedFont(StandardFonts.Helvetica), sb: bold } : null;
  pages.forEach((page, i) => {
    const { W, H, m } = seenSpace(page);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...m));
    drawNotes(page, i, W, H, m);
    page.pushOperators(popGraphicsState());
  });
  return doc.save();

  // Drawings and arrows go under the words, as on the screen: one see-through group, multiplied into the page.
  function drawUnder(page, strokes, W, H) {
    const ops = [];
    const path = (d, look) => ops.push(...drawSvgPath(d, { x: 0, y: H, scale: 1, rotate: degrees(0), color: undefined, borderColor: undefined, borderWidth: 0, ...look }));
    let pad = 1;
    for (const st of strokes) {
      if (!st.p || st.p.length < 2) continue;
      const line = { borderColor: hex(st.c), borderWidth: Math.max(0.5, st.w * W), borderLineCap: LineCapStyle.Round };
      pad = Math.max(pad, line.borderWidth);
      if (!st.arrow) { path(strokePath(st.p, W, H), line); continue; }
      const s = arrowShape(st, W, H), at = q => q.join(' ');
      const pull = end => end.map((n, k) => n + (s.ctrl[k] - n) * 2 / 3);      // the same curve as a C: this library draws a Q a little off
      path(`M ${at(s.tail)} ${s.ctrl ? `C ${at(pull(s.tail))} ${at(pull(s.neck))}` : 'L'} ${at(s.neck)}`, line);
      path(`M ${at(s.tip)} L ${at(s.left)} L ${at(s.right)} Z`, { color: hex(st.c) });
    }
    if (!ops.length) return;
    const group = doc.context.register(doc.context.formXObject(ops, { BBox: [-pad, -pad, W + pad, H + pad], Group: { Type: 'Group', S: 'Transparency', I: true } }));
    const blend = page.node.newExtGState('MptUnder', doc.context.obj({ Type: 'ExtGState', BM: 'Multiply' }));
    page.pushOperators(pushGraphicsState(), setGraphicsState(blend), drawObject(page.node.newXObject('MptNotes', group)), popGraphicsState());
  }

  // x, y: its corner, measured from the top of the space `top` points up. The same layout as on the screen (beat.js).
  function drawBeat(page, b, x, y, sp, top, color = b.c) {
    const L = beatLayout(b), fill = hex(b.box ? b.c : color);
    if (b.box) page.drawRectangle({ x, y: top - y - L.h * sp, width: L.w * sp, height: L.h * sp, color: rgb(1, 1, 1) });
    page.drawSvgPath(L.path, { x, y: top - y + L.y0 * sp, scale: sp, color: fill, borderWidth: 0 });
    for (const n of L.names) {
      const t = safeText(bold, n.t);
      let size = 2.15 * sp;
      const room = n.w * 1.06 * sp, tw = bold.widthOfTextAtSize(t, size);
      if (tw > room) size *= room / tw;
      page.drawText(t, { x: x + (n.x + n.w / 2) * sp - bold.widthOfTextAtSize(t, size) / 2, y: top - y - n.y * sp, size, font: bold, color: fill });
    }
  }

  function drawNotes(page, i, W, H, m) {
    // Transposed chords: white out the old chord name and write the new one.
    if (shift) for (const { ch, text } of transposeChords(song, i)) {
      const font = ch.mono ? (ch.b ? fonts.mb : fonts.m) : (ch.b ? fonts.sb : fonts.s);
      page.drawRectangle({ x: ch.x - 1, y: H - ch.by - ch.desc * ch.fs - 1, width: ch.w + 2, height: (ch.asc + ch.desc) * ch.fs + 2, color: rgb(1, 1, 1) });
      let size = ch.fs;
      const room = Math.max(ch.w, ch.room - ch.fs * 0.35), tw = font.widthOfTextAtSize(text, size);
      if (tw > room) size *= room / tw;
      page.drawText(safeText(font, text), { x: ch.x, y: H - ch.by, size, font, color: hex(ch.c || '#000000') });
    }
    if (hasBanner(song, i)) {
      // The banner goes over the blank top margin, as on the screen. The page gets taller if it needs
      // more room than that, and shorter if the margin is bigger than the banner (band below 0).
      const L = bannerLayout({ banner: { ...song.banner, text: safeText(bold, song.banner.text || '') } }, W,
        (t, f) => bold.widthOfTextAtSize(t, f));
      const band = bandFor(L, song, i, W, H, blankTop(song, i));
      const at = (u, v) => [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]];
      const [ax, ay] = at(0, 0), [bx, by] = at(W, H + band);
      const box = [Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay)];
      for (const set of ['setMediaBox', 'setCropBox', 'setTrimBox', 'setBleedBox']) page[set](...box);
      if (band > 0) page.drawRectangle({ x: 0, y: H, width: W, height: band, color: rgb(1, 1, 1) });
      const top = H + band;
      page.drawRectangle({ x: L.x, y: top - L.y - L.h, width: L.w, height: L.h, color: hex(L.color) });
      L.lines.forEach((line, k) => {
        page.drawText(line, { x: L.x + L.padX, y: top - (L.textY + L.lineH * k + L.font * 0.95), size: L.font, font: bold, color: hex(inkOn(L.color)) });
      });
      for (const q of L.beats) drawBeat(page, q.beat, q.x, q.y, q.sp, top, inkOn(L.color));
    }
    const a = song.ann && song.ann[i];
    if (!a) return;
    drawUnder(page, a.strokes || [], W, H);
    for (const tb of a.texts || []) {
      const size = (tb.s || TEXT_SIZES.m) * W;
      const lines = safeText(bold, String(tb.t || '')).split('\n');
      lines.forEach((line, k) => {
        const x = tb.x * W;
        // canvas draws with textBaseline 'top'; PDF text sits on the baseline
        const y = H - (tb.y * H + k * size * 1.15) - size * 0.8;
        if (tb.halo !== false) {
          const o = size * 0.07;
          for (const [dx, dy] of [[o, 0], [-o, 0], [0, o], [0, -o], [o, o], [-o, -o], [o, -o], [-o, o]]) {
            page.drawText(line, { x: x + dx, y: y + dy, size, font: bold, color: rgb(1, 1, 1) });
          }
        }
        page.drawText(line, { x, y, size, font: bold, color: hex(tb.c) });
      });
    }
    for (const b of a.beats || []) drawBeat(page, b, b.x * W, b.y * H, b.s * W, H);
  }
}

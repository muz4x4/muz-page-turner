// Writes HELP.md from js/help.js so the app and the repo help match. Run: node tools/build-help.mjs
import { writeFileSync } from 'node:fs';
import { HELP, HELP_INTRO } from '../js/help.js';
import { HELP_SHOTS } from '../js/helpshots.js';
let md = '# Muz Page Turner: help\n\nThe same help is in the app: tap **Help** at the bottom right.\n';
md += `\n${HELP_INTRO.what}\n\n` + HELP_INTRO.thumbs.map(t => `<img src="${t.src}" alt="${t.cap}" width="140">`).join(' ') + '\n';
md += '\n### Why you’ll like it\n\n' + HELP_INTRO.why.map(t => `- ${t}`).join('\n') + '\n';
md += '\n### Main features\n\n' + HELP_INTRO.features.map((t, i) => `${i + 1}. ${t}`).join('\n') + '\n';
for (const s of HELP) {
  md += `\n## ${s.title}\n\n`;
  for (const sh of HELP_SHOTS[s.title] || []) md += `![${sh.alt}](${sh.src})\n\n` + sh.notes.map((t, i) => `${i + 1}. ${t}`).join('\n') + '\n\n';
  md += s.items.map((t, i) => `${i + 1}. ${t}`).join('\n') + '\n';
}
writeFileSync(new URL('../HELP.md', import.meta.url), md);
console.log('HELP.md written');

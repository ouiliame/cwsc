// Regenerate the linked survey and the enamel designs with node draw.mjs.
import { mkdirSync, writeFileSync } from 'node:fs';
import tools from './tools.json' with { type: 'json' };

const paper = '#fff7e4',
  black = '#222321',
  orange = '#ff7700',
  stone = '#c8c4b6';
const save = (file, source) => writeFileSync(new URL(file, import.meta.url), source + '\n');
const repeat = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
const p = (d, fill = 'none', w = 1.6) => `<path d="${d}" fill="${fill}" stroke-width="${w}"/>`;
const r = (x, y, w, h, fill = paper, sw = 1) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" stroke-width="${sw}" fill="${fill}"/>`;
const dot = (x, y, radius, fill = paper, w = 1.5) =>
  `<circle cx="${x}" cy="${y}" r="${radius}" fill="${fill}" stroke-width="${w}"/>`;
const move = (x, y, src) => `<g transform="translate(${x} ${y})">${src}</g>`;
const glyphs = {
  academy:
    p('M29 38L55 42 81 38V72L55 77 29 72Z', paper, 3) +
    p('M55 42V77M35 58L49 60M35 64L49 66M61 51L75 49M61 57L75 55M61 63L75 61') +
    r(38, 36, 10, 16, orange, 2),
  editors:
    p('M32 77L36 59 67 28 82 43 51 74Z', orange, 3) +
    p('M32 77L36 59 51 74Z', paper, 2) +
    p('M33 76L35 68 41 74Z', black) +
    p('M43 66L67 42M58 37L73 52', 'none', 3) +
    r(61, 70, 17, 5, black),
  packages:
    p('M30 42L55 29 80 42V71L55 84 30 71Z', paper, 3) +
    p('M30 42L55 55 80 42 55 29Z', orange, 3) +
    p('M55 55V84M42 36L67 49V60', 'none', 3) +
    r(38, 56, 10, 10, orange, 2),
  cwfiddle:
    r(27, 35, 56, 39, paper, 3) +
    r(31, 40, 48, 29, black) +
    p('M38 48L46 55 38 62M50 61H62', 'none', 3).replace('path ', 'path stroke="#fff7e4" ') +
    r(61, 46, 11, 11, orange, 0) +
    p('M54 75V81M43 82H66', 'none', 4),
  compiler:
    r(37, 35, 8, 43, stone, 3) +
    r(65, 35, 8, 43, stone, 3) +
    r(32, 30, 46, 10, paper, 3) +
    r(49, 40, 12, 12, black) +
    r(43, 50, 24, 7, paper, 3) +
    r(48, 60, 14, 14, orange, 2) +
    r(29, 74, 52, 7, paper, 3),
  simulate:
    p('M55 31A24 24 0 1 1 32 62', 'none', 6) +
    p('M57 22L43 32 57 41Z', black) +
    r(44, 46, 21, 21, orange, 3) +
    p('M23 56H39M27 49H35', 'none', 3),
  ports:
    p('M32 71V34H44V71M26 39H80L66 30H40M66 40V56M32 46L44 57 32 68M44 46L32 57 44 68', paper, 3) +
    r(56, 54, 20, 17, orange, 3) +
    p('M27 77Q34 72 41 77T55 77T69 77T83 77', 'none', 3),
  visualizer:
    p('M35 40V69H66M55 40H76V54M55 40V69', 'none', 4) +
    r(26, 31, 18, 18, orange, 3) +
    dot(76, 40, 8, paper, 3) +
    r(46, 60, 18, 18, paper, 3) +
    dot(76, 69, 8, orange, 3),
  explorer:
    p('M62 62L81 81', 'none', 10) +
    dot(49, 49, 22, paper, 4) +
    dot(49, 49, 17, stone, 1) +
    r(41, 41, 16, 16, orange, 2) +
    p('M66 66L80 80', 'none', 3).replace('path ', 'path stroke="#fff7e4" '),
};
mkdirSync(new URL('pins/', import.meta.url), { recursive: true });
for (const [key, name] of tools) {
  if (!glyphs[key]) throw Error(key);
  save(
    'pins/' + key + '.svg',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 110 110" stroke="${black}" stroke-linejoin="round" stroke-linecap="round">
<title>${name}</title>
${dot(55, 56, 52, stone, 2)}${dot(55, 54, 51, black, 1)}${dot(55, 54, 47, paper, 0)}${dot(55, 54, 44, orange, 2)}${dot(55, 54, 38, paper, 2)}
${glyphs[key]}${dot(55, 13, 2, black, 1)}${dot(55, 95, 2, black, 1)}
</svg>`,
  );
}

function tree(x, y) {
  return move(
    x,
    y,
    p('M0 1L17 -1 24 -5H4Z', stone, 0.5) +
      p('M0 0V-14', 'none', 2) +
      p('M0 -42Q17 -10 0 -9Q-17 -10 0 -42Z', paper, 1) +
      p('M0 -9V-30Q10 -13 0 -9', black, 1),
  );
}
function story(width, count, windows) {
  return repeat(count, (i) =>
    move(
      0,
      -i * 24,
      r(0, -24, width, 24) +
        repeat(windows, (j) =>
          move(
            ((j + 0.5) * width) / windows,
            -6,
            r(-5, -13, 10, 13, black) + r(-4, -12, 3, 10, stone, 0) + p('M-7 0H7M-5 -9H5'),
          ),
        ),
    ),
  );
}
function hall(x, y, width, floors, windows) {
  const h = floors * 24;
  return move(
    x,
    y,
    p(`M0 0H${width + 34}l38 -24h${-width}Z`, stone, 0.6) +
      story(width, floors, windows) +
      move(
        width,
        0,
        '<g transform="skewY(-32)">' + story(38, floors, 3) + r(0, -h, 38, h, 'url(#hatch)', 1) + '</g>',
      ) +
      move(
        0,
        -h,
        p(`M-3 0l40 -25h${width + 5}l-40 25Z`, stone, 1) +
          r(-3, -3, width + 6, 6) +
          p(`M${width + 3} 3l40 -25v-6l-40 25Z`, stone) +
          p(`M6 -6l25 -15h${width - 8}l-25 15Z`, 'url(#hatch)', 1),
      ),
  );
}
const stairs = (x) =>
  move(
    x,
    0,
    repeat(4, (i) => r(-16 - i * 2, i * 2, 32 + 4 * i, 2, paper, 0.7)) +
      r(-10, -21, 20, 21, black) +
      r(-1, -21, 2, 21, paper, 0),
  );
const flag = (x, y) =>
  move(x, y, p('M0 0V-48', 'none', 2) + r(0, -48, 20, 20, orange, 1) + dot(0, -51, 2, black));
const tower = (x, y) =>
  move(
    x,
    y,
    hall(-14, 0, 28, 2, 2) +
      p('M-17 -51L9 -88 17 -51Z', black) +
      p('M17 -51L9 -88 55 -75Z', stone) +
      dot(0, -36, 10, paper, 2) +
      p('M0 -43V-36H6'),
  );
const gates = repeat(3, (i) =>
  move(13 + i * 41, 0, r(0, -28, 34, 28, stone, 2) + repeat(6, (j) => p(`M0 ${-4 * j}h34`, 'none', 0.7))),
);
const buildings = [
  hall(-79, 0, 136, 3, 8) +
    p('M-82 -73L-10 -103 61 -73Z', paper, 2) +
    dot(-10, -84, 6, orange) +
    stairs(-10) +
    flag(29, -87),
  hall(-91, 0, 90, 2, 5) +
    hall(-15, 0, 72, 4, 4) +
    stairs(-47) +
    r(1, -87, 40, 23, orange, 2) +
    p('M10 -81l6 5 -6 5M20 -71H32', 'none', 2.6),
  hall(-84, 0, 144, 2, 9) + move(-84, 0, gates) + repeat(3, (i) => r(-74 + i * 45, -43, 31, 10, orange, 1)),
  hall(-86, 0, 98, 3, 6) + tower(24, 0) + stairs(-43) + flag(33, -88),
  hall(-78, 0, 130, 2, 7) +
    repeat(3, (i) =>
      move(-66 + i * 39, -49, p('M0 0L33 -21V0Z', paper) + p('M33 0V-21L69 -43V-22Z', stone)),
    ) +
    stairs(-19) +
    flag(-67, -48),
  hall(-88, 0, 139, 2, 8) +
    p('M-72 -57A60 60 0 0 1 48 -57Z', paper, 2) +
    p('M-12 -117Q-64 -103 -51 -57M-12 -117Q38 -101 29 -57M-12 -117V-57M-60 -91H36M-68 -77H44') +
    stairs(-14) +
    r(-23, -83, 22, 22, orange, 1),
  hall(-90, 0, 110, 1, 5) +
    move(
      44,
      0,
      p('M-11 0L0 -91 13 0Z', paper, 2) +
        p('M-6 -11L5 -27 -6 -42 5 -57 -3 -72M-54 -89L4 -110 60 -89Z') +
        r(-58, -90, 120, 7, black) +
        p('M-46 -82V-54M-27 -82V-54') +
        r(-46, -57, 19, 19, orange),
    ) +
    stairs(-51),
  hall(-90, 0, 73, 2, 4) +
    hall(-11, 0, 63, 3, 3) +
    stairs(-51) +
    move(
      27,
      -95,
      p('M-28 28L0 -32 28 13M0 -32V-52M-14 -25Q-26 -37 -14 -47M14 -25Q26 -37 14 -47', 'none', 2) +
        r(-7, -44, 14, 14, orange),
    ),
  hall(-85, 0, 125, 3, 7) +
    stairs(-33) +
    move(
      -4,
      -87,
      p('M-37 0A37 37 0 0 1 37 0Z', paper, 2) +
        p('M-16 0Q-20 -25 0 -37Q23 -20 18 0') +
        p('M-4 -22L48 -58 57 -42 4 -17Z', black) +
        p('M48 -59L58 -41', 'none', 6).replace('path ', 'path stroke="#ff7700" '),
    ),
];
const label = (x, y, size, text, align = 'start') =>
  `<text x="${x}" y="${y}" font-size="${size}" text-anchor="${align}" stroke="none" fill="${black}" font-weight="bold">${text}</text>`;
const road = (d) =>
  p(d, 'none', 26).replace('path ', 'path stroke="#c9c5b7" ') +
  p(d, 'none', 1.5).replace('path ', 'path stroke="#fff7e4" stroke-dasharray="14 9" ');
let map = `<svg xmlns="http://www.w3.org/2000/svg" id="works-plan" viewBox="0 0 960 834" stroke="${black}" stroke-linejoin="round" font-family="Berkeley Mono,monospace">
<title>Terran One · CWScript site plan</title>
<defs><pattern id="hatch" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 4L4 0" stroke="${black}" stroke-width=".7"/></pattern>
<pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M0 24V0H24" stroke="#ded9c9" fill="none" stroke-width=".9"/></pattern></defs>
<style>#works-plan a:hover .lot,#works-plan a:focus .lot{fill:#ff7700;stroke-width:3}#works-plan text{font-family:"Berkeley Mono",monospace}</style>
${r(0, 0, 960, 834, paper, 0)}${r(14, 14, 932, 806, 'url(#grid)', 2)}${r(22, 22, 916, 790, 'none', 0.7)}
${r(36, 36, 22, 22, orange)}${label(71, 54, 20, 'TERRAN ONE   /   DEPARTMENT OF PUBLIC WORKS')}${label(919, 54, 18, 'SITE PLAN   01', 'end')}${p('M22 74H938')}
${road('M335 75L313 275L346 502L309 758M650 75L619 275L649 502L611 758M23 287H938M23 517H938M23 748H938')}
${repeat(3, (i) => repeat(3, (j) => move(177 + j * 300, 219 + i * 230, tree(-108, 4) + tree(-128, 9) + tree(109, -41) + tree(126, -49))))}
${repeat(3, (i) =>
  repeat(2, (j) =>
    move(
      291 + j * 302,
      287 + i * 230,
      repeat(5, (k) => r(k * 5, -9, 2, 18, paper, 0)),
    ),
  ),
)}
`;
tools.forEach(([id, name, url], i) => {
  const no = String(i + 1).padStart(2, '0');
  const x = 177 + (i % 3) * 300,
    y = 219 + Math.floor(i / 3) * 230;
  map += `<a href="https://cwscript.com/${url}" aria-label="${name}"><title>${name}</title>${move(
    x,
    y,
    r(-126, -142, 252, 190, 'transparent', 0) +
      buildings[i] +
      r(-111, 18, 222, 33, paper, 1.6).replace('rect ', 'rect class="lot" ') +
      r(-111, 18, 40, 33, orange, 1.6) +
      label(-91, 41, 18, no, 'middle') +
      label(20, 41, 19, name, 'middle'),
  )}</a>\n`;
});
map +=
  label(39, 795, 16, 'SURVEY   /   22 DEC 2026') +
  label(918, 795, 16, 'CWScript   ·   NOT TO SCALE', 'end') +
  '</svg>';
save('site-plan.svg', map);

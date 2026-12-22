// Integer plan coordinates. Each station gets a local origin on the sheet.
// A unit projects to (1, 1/√3), (-1, 1/√3) or (0, -2/√3).
export type Point = [number, number];
const slope = 1 / Math.sqrt(3);
const n = (x: number) => +x.toFixed(2);
export function project(x: number, y: number, z = 0): Point {
  return [x - y, n((x + y - 2 * z) * slope)];
}
export const paper = 'var(--paper)',
  ink = 'var(--ink)',
  dim = 'var(--dim)',
  accent = 'var(--accent)',
  rule = 'var(--rule-ink)';
export const orange = '#ff7700';
export const escapeXML = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export function place(x: number, y: number, body: string) {
  return `<g transform="translate(${n(x)} ${n(y)})">${body}</g>`;
}
export function path(d: string, stroke = dim, fill = 'none', attrs = '') {
  return `<path d="${d}" stroke="${stroke}" fill="${fill}" ${attrs}/>`;
}
export function line(points: Point[], stroke = dim, fill = 'none', attrs = '') {
  return path(
    'M' + points.map(([x, y]) => n(x) + ',' + n(y)).join('L') + (fill === 'none' ? '' : 'Z'),
    stroke,
    fill,
    attrs,
  );
}
export function label(x: number, y: number, text: string, color = ink, size = 12, anchor = 'middle') {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${color}" stroke="none" font-size="${size}">${escapeXML(text)}</text>`;
}
export const repeat = (count: number, fn: (i: number) => string) =>
  Array.from({ length: count }, (_, i) => fn(i)).join('');
// A face is centered about its station. Double the plan coordinates so
// that odd edge lengths still have an integral center on the half grid.
export function corner(x: number, y: number, z: number): Point {
  const [u, v] = project(x + y, y - x, z * 2);
  return [u / 2, n(v / 2)];
}
export function tile(side: number, z: number, stroke = dim, fill = 'none') {
  return line(
    [corner(-side, 0, z), corner(0, -side, z), corner(side, 0, z), corner(0, side, z), corner(-side, 0, z)],
    stroke,
    fill,
  );
}
type Finish = 'steel' | 'white' | 'hot' | 'dark';
const faces = {
  steel: ['var(--deck)', 'var(--side)', paper, dim],
  white: ['var(--cap)', 'var(--silver)', 'var(--shade)', paper],
  hot: ['#ffac61', orange, '#ab4700', '#502300'],
  dark: ['var(--side)', paper, paper, dim],
};
export function slab(side: number, h: number, z = 0, finish: Finish = 'steel') {
  const [top, left, right, edge] = faces[finish];
  const [l, f, r] = [corner(-side, 0, z), corner(0, side, z), corner(side, 0, z)];
  const [a, b, c] = [corner(-side, 0, z + h), corner(0, side, z + h), corner(side, 0, z + h)];
  return line([l, f, b, a], edge, left) + line([f, r, c, b], edge, right) + tile(side, z + h, edge, top);
}
export const cube = (side: number, z = 0, finish: Finish = 'steel') => slab(side, side, z, finish);
export function coin(side: number, finish: Finish = 'hot') {
  return cube(side, 0, finish) + tile(Math.round(side * 0.52), side, finish === 'hot' ? '#843600' : paper);
}
export function tray(side: number) {
  return slab(side, 4) + tile(side - 4, 4, dim, paper) + tile(side - 7, 4, rule);
}
export function contract(side: number, height: number) {
  const left = corner(-side + 4, 4, 7);
  const vents = repeat(Math.floor((side - 6) / 4), (i) => {
    const x = left[0] + i * 4;
    return 'M' + x + ',' + n(left[1] + i * 4 * slope) + 'v-' + (height - 5);
  });
  return (
    tray(side + 4) +
    slab(side, height, 5, 'dark') +
    path(vents, dim) +
    line([corner(4, side - 4, 8), corner(side - 4, 4, 8)], accent) +
    slab(side + 1, 3, height + 6) +
    tile(side - 4, height + 9, dim, paper)
  );
}
// The last layer can be partly full. Its top stays parallel to the others.
export function stack(side: number, height: number, finish: Finish = 'hot', pitch = side) {
  if (height <= 0) return '';
  const top = n(height * 2 * slope);
  const seams = repeat(Math.ceil(height / pitch) - 1, (i) => {
    const y = n((i + 1) * pitch * 2 * slope);
    return 'M-' + side + ',' + n(-y - side * slope) + 'L0,' + n(-y) + 'l' + side + ',' + n(-side * slope);
  });
  const grid = repeat(Math.floor((side - 1) / pitch), (i) => {
    const x = (i + 1) * pitch;
    const y = n(-x * slope);
    return 'M-' + x + ',' + y + 'v-' + top + 'M' + x + ',' + y + 'v-' + top;
  });
  const shade = faces[finish][3];
  const at = (x: number, y: number) => corner(x, y, height).join(',');
  const lid = repeat(Math.ceil(side / pitch) - 1, (i) => {
    const x = (i + 1) * pitch;
    return 'M' + at(x, side - x) + 'L' + at(x - side, -x) + 'M' + at(-x, side - x) + 'L' + at(side - x, -x);
  });
  return (
    slab(side, height, 0, finish) +
    place(0, side * slope, path(seams + grid, shade)) +
    path(lid, shade, 'none', 'opacity=".55"')
  );
}
export function meter(height: number, tick: number, side = 1) {
  return path(
    'M0,0V-' +
      height +
      repeat(Math.floor(height / tick) + 1, (i) => 'M0,-' + n(i * tick) + 'h' + (i % 5 ? 3 : 7) * side),
    dim,
  );
}
export function wire(points: Point[], reply = false) {
  return line(points, reply ? accent : dim, 'none', reply ? 'stroke-dasharray="4 4"' : '');
}
export function conveyor(a: Point, b: Point, width = 9, reverse = false) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    len = Math.hypot(dx, dy);
  const angle = n((Math.atan2(dy, dx) * 180) / Math.PI);
  const half = width / 2;
  return (
    `<g transform="translate(${a}) rotate(${angle})">` +
    path(`M0,-${half}H${n(len)}v${width}H0Z`, dim, 'var(--side)') +
    path(
      repeat(Math.floor(len / 6), (i) => 'M' + i * 6 + ',' + (-half + 1) + 'v' + (width - 2)),
      rule,
    ) +
    place(
      len * 0.5,
      0,
      path(reverse ? 'M4,-4L0,0L4,4' : 'M-4,-4L0,0L-4,4', accent, 'none', 'style="stroke-width:1.6"'),
    ) +
    '</g>'
  );
}
export function gate(open: boolean, failed = false) {
  return (
    tray(24) +
    place(-14, 0, slab(5, 28, 4)) +
    place(14, 0, slab(5, 28, 4)) +
    path(open ? 'M-16,-32h4v-20h-4Z' : 'M-14,-34h28v4h-28Z', accent, accent) +
    (failed ? path('M-7,-23L7,-9M-7,-9L7,-23', accent) : '')
  );
}

export function sheet(height: number, title: string, description: string, body: string) {
  const corners = repeat(4, (i) =>
    place(i % 2 ? 470 : 10, i < 2 ? 10 : height - 10, path('M-3,0H3M0,-3V3', rule)),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="${height * 2}" viewBox="0 0 480 ${height}" role="img" aria-label="${escapeXML(title + '. ' + description)}" font-family="'Berkeley Mono',ui-monospace,monospace" stroke-width=".8" stroke-linejoin="round"><title>${escapeXML(title)}</title><desc>${escapeXML(description)}</desc><rect width="480" height="${height}" fill="${paper}"/>${corners}${body}</svg>`;
}

// A rectangular beam centered on a station. The long and short edges follow
// the same two plan axes as a square slab.
export function beam(width: number, depth: number, height: number, z = 0, finish: Finish = 'steel') {
  const [top, left, right, edge] = faces[finish];
  const corners = (level: number) =>
    [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) =>
      project(x * width / 2, y * depth / 2, level),
    );
  const [l, f, r] = corners(z);
  const [a, b, c, d] = corners(z + height);
  return line([l, f, b, a], edge, left) + line([f, r, c, b], edge, right) + line([a, b, c, d], edge, top);
}

// Start and end are fractions of a single replay, including any return trip.
export function shipment(points: Point[], start = 0, end = 1, cargo = coin(11)) {
  return `<g data-journey="${points.join(' ')}" data-window="${start},${end}" opacity="0">${cargo}</g>`;
}

// Keep the base fixed while interpolating between exact balance readings.
export function layers(side: number, height: number, finish: 'hot' | 'white', pitch: number) {
  return `<g data-column="${side},${height},${finish},${pitch}">${stack(side, height, finish, pitch)}</g>`;
}

export function lattice(x: number, y: number, columns: number, rows: number) {
  const dots = repeat(rows, i => repeat(columns, j =>
    'M' + (j * 28 + (i % 2) * 14) + ',' + n(i * 14 * slope) + 'h1.3',
  ));
  return place(x, y, path(dots, rule, 'none', 'opacity=".6"'));
}

// A two-line legend leaves room for larger type on a narrow sheet.
export function legend(x: number, y: number, name: string, value: string, color = accent) {
  return label(x, y, name, dim) + label(x, y + 21, value, color, 14);
}

export function belt(points: Point[], width = 11) {
  return points.slice(1).map((p, i) => conveyor(points[i], p, width)).join('');
}

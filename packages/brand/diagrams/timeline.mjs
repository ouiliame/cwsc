import { readFileSync, writeFileSync } from 'node:fs';

const rows = JSON.parse(readFileSync(new URL('timeline.json', import.meta.url), 'utf8'));
const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const step = 72;
const height = rows.length * step + 24;
const description = [];
const points = rows.map(({ date, commit, title, detail, author, source }, i) => {
  if (!source?.includes(`/${commit}`) || !author || !title || !detail || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < rows[i - 1]?.date ||
      !/^[0-9a-f]{7,12}$/.test(commit) || title.length > 29 || detail.length > 38) {
    throw new Error(`Check the date, commit or label widths in row ${i + 1}`);
  }
  description.push(`${date}. Commit ${commit} by ${author}. ${title}. ${detail}`);
  return `    <g transform="translate(0 ${12 + step * i})">
      <path fill="#ff7700" d="M180 26h20v20h-20z" aria-hidden="true"/>
      <text x="26" y="31">${date}</text>
      <text x="26" y="56" class="secondary">${commit}</text>
      <text x="230" y="31" class="event">${escape(title)}</text>
      <text x="230" y="56" class="secondary">${escape(detail)}</text>${i === rows.length - 1 ? '' : `
      <path class="rule" d="M26 ${step + 0.5}H154 M230 ${step + 0.5}H614" aria-hidden="true"/>`}
    </g>`;
});

const diagram = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="${height}" viewBox="0 0 640 ${height}" role="img" aria-labelledby="versions-title" aria-describedby="versions-desc">
  <title id="versions-title">Selected revisions across CWScript compilers</title>
  <desc id="versions-desc">${escape(description.join(' '))}</desc>
  <style>
    .revisions .page { fill:#1b1b1b }
    .revisions .rule { stroke:#3a3a3a }
    .revisions .spine { stroke:#aeaeae }
    .revisions text { font-family:"Berkeley Mono",ui-monospace,monospace; fill:#f4f4f4; font-size:19px }
    .revisions .event { font-size:20px; font-weight:bold }
    .revisions .secondary { fill:#aeaeae; font-size:16px }
    @media (prefers-color-scheme:light) {
      .revisions .page { fill:#fff }
      .revisions .rule { stroke:#d6d6d6 }
      .revisions .spine { stroke:#616161 }
      .revisions text { fill:#262626 }
      .revisions .secondary { fill:#565656 }
    }
  </style>
  <g class="revisions">
    <rect class="page" width="640" height="${height}"/>
    <path class="spine" d="M190 48V${height - 48}" aria-hidden="true"/>
${points.join('\n')}
  </g>
</svg>
`;
writeFileSync(new URL('version-timeline.svg', import.meta.url), diagram);

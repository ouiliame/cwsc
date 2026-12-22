import astroport from './astroport.svg?raw';
import anchor from './anchor.svg?raw';
import terraswap from './terraswap.svg?raw';
import mirror from './mirror.svg?raw';
import mars from './mars.svg?raw';
import dao from './dao-dao.svg?raw';

const tile = (svg: string, background = '#fff') => ({
  src: 'data:image/svg+xml;base64,' + btoa(svg), background,
});
const dark = '#1b1b1b';
export const marks = {
  astroport: tile(astroport, dark), anchor: tile(anchor), terraswap: tile(terraswap),
  mirror: tile(mirror, dark), mars: tile(mars, dark), 'dao-dao': tile(dao, dark),
};
export type Project = keyof typeof marks;
const aliases: Record<string, Project> = {
  credit: 'mars', 'mars-credit': 'mars', 'mirror-mint': 'mirror',
  'terraswap-router': 'terraswap', 'terraswap-route': 'terraswap',
  'astroport-route': 'astroport', 'astroport-rewards': 'astroport', 'anchor-bid': 'anchor',
  'cw20-stake': 'dao-dao', 'staking-shares': 'dao-dao', stream: 'dao-dao', 'linear-stream': 'dao-dao',
};
export function projectFor(id: string): Project | undefined {
  return Object.hasOwn(marks, id) ? id as Project : aliases[id];
}

// Parent coordinates span one square face. Embed the file so saved diagrams work offline.
export function plaque(project: Project) {
  const { src, background } = marks[project];
  return `<g stroke="none" data-plaque="${project}"><rect width="1" height="1" fill="${background}"/><image x=".1" y=".1" width=".8" height=".8" href="${src}"/></g>`;
}

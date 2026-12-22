import { plaque } from '../../../../../packages/brand/projects/marks';
import logo from '../../../../../packages/brand/logo.svg?raw';

// Fit the original artwork to the unit face used by the projection.
const mark = logo.slice(logo.indexOf('<path'), logo.indexOf('</svg>'));
const side = logo.match(/viewBox="0 0 (\d+) \d+"/)![1];
export const stamp = (svg: string) =>
  svg.replace('<!--astroport-->', () => plaque('astroport'))
    .replace('<!--mark-->', '<g transform="scale(' + 1 / Number(side) + ')">' + mark + '</g>');

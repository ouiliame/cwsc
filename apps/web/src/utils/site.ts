import { manifest } from '../generated/site.json';

export const base = import.meta.env.BASE_URL.replace(/\/$/, '');
export const href = (path = '') => base + '/' + path.replace(/^\//, '');
export const asset = (id: string) => {
  const name = (manifest as Record<string, string>)[id];
  return name ? href(name) : undefined;
};
export const github = 'https://github.com/ouiliame/cwsc';
export const migration = 'https://github.com/CosmWasm/cosmwasm/blob/v2.0.0/MIGRATING.md#15x---200';
export const playground = (code: string) => href('playground/#code=' + encodeURIComponent(code));

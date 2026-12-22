import { tools } from '@/components/studio/config';
import { href } from '@/utils/site';

export const labels = { packages: 'Packages', ...tools };
export const packagePage = (name = '') =>
  href('packages/' + (name && name + '/'));
export const openStudio = (code: string) =>
  href('studio/#code=' + encodeURIComponent(code));

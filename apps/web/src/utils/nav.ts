import { getCollection } from 'astro:content';
import { sectionKeys, sections, type Section } from './sections';
import { href } from './site';

export async function allPages() {
  const groups = await Promise.all(sectionKeys.map(async section => {
    const docs = await getCollection(section, ({ data }) => !data.draft);
    return docs.sort((a, b) => a.data.order - b.data.order || a.id.localeCompare(b.id))
      .map(doc => {
        const path = (section + '/' + doc.id).replace(/\/index$/, '');
        const label = doc.data.label || doc.data.title;
        return { section, path, label, url: href(path + '/'), doc };
      });
  }));
  return groups.flat();
}

export type Page = Awaited<ReturnType<typeof allPages>>[number];
export type NavItem = Pick<Page, 'section' | 'label' | 'url' | 'path'>;
export const navigation = async (): Promise<NavItem[]> =>
  (await allPages()).map(({ section, label, url, path }) => ({ section, label, url, path }));

export const group = (items: NavItem[], section: Section) => ({
  label: sections[section],
  entries: items.filter(item => item.section === section),
});

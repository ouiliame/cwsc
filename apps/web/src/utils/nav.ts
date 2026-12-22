import { getCollection } from 'astro:content';
import { sectionKeys, sections, toolLinks, type Section } from './sections';
import { href } from './site';

export type NavItem = { section: Section; path: string; label: string; url: string };
const item = (section: Section, path: string, label: string): NavItem =>
  ({ section, path, label, url: href(path + '/') });

export async function allPages() {
  const groups = await Promise.all(sectionKeys.map(async key => {
    const docs = await getCollection(key, ({ data }) => !data.draft);
    return docs.sort((a, b) => a.data.order - b.data.order || a.id.localeCompare(b.id))
      .map(doc => {
        const path = (key + '/' + doc.id).replace(/\/index$/, '');
        const section = key === 'compiler' ? 'design' : key === 'examples' ? 'learn'
          : key === 'playground' ? 'tools' : path === 'learn/install' ? 'build' : key;
        return { ...item(section, path, doc.data.label || doc.data.title), doc };
      });
  }));
  return groups.flat();
}

export type Page = Awaited<ReturnType<typeof allPages>>[number];
export async function navigation(pages?: Page[]): Promise<NavItem[]> {
  const entries = pages ?? await allPages();
  return sectionKeys.flatMap(section => {
    if (section === 'tools') return toolLinks.map(([name,path]) => item(section,path,name));
    const links = entries.filter(entry => entry.section === section)
      .map(({ section, path, label }) => item(section, path, label));
    if (section === 'learn') links.unshift(item(section, 'academy', 'Academy'));
    return links;
  });
}

export const group = (items: NavItem[], section: Section) => ({
  label: sections[section],
  entries: items.filter(item => item.section === section),
});

import { getCollection } from 'astro:content';
import { sectionKeys, toolLinks, type Section } from './sections';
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
  return chapters.flatMap(chapter => chapter.sections).flatMap(section => {
    if (section === 'tools') return toolLinks.map(([name,path]) => item(section,path,name));
    const links = entries.filter(entry => entry.section === section)
      .map(({ section, path, label }) => item(section, path, label));
    if (section === 'start') links.push(item(section, 'tour', 'CWScript tour'));
    if (section === 'learn') links.unshift(item(section, 'academy', 'Academy'));
    return links;
  });
}

// Collections retain their URLs and breadcrumbs independently of the reading order.
export const chapters: { label: string; sections: Section[] }[] = [
  { label: 'Introduction', sections: ['start'] },
  { label: 'Learn', sections: ['learn', 'cookbook'] },
  { label: 'Language reference', sections: ['language'] },
  { label: 'Build and deploy', sections: ['build', 'chains', 'security'] },
  { label: 'Ports and casebook', sections: ['ports', 'casebook'] },
  { label: 'Tools', sections: ['tools'] },
  { label: 'Design and history', sections: ['design', 'inception'] },
  { label: 'Project', sections: ['status', 'handbook', 'roadmap', 'changelog', 'department', 'credits'] },
];

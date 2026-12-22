import { readFileSync } from 'node:fs';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { themes } from '@cwscript/grammar';
import { href } from '@/utils/site';
import { lessons, type Lesson } from '@cwscript/academy';

export const link = (lesson: Lesson) => href(lesson.id === lessons[0].id ? 'academy/' : 'academy/' + lesson.id + '/');
export const number = (index: number) => String(index + 1).padStart(2, '0');
export const filename = (source: string) => source.match(/\bcontract\s+(\w+)/)?.[1] + '.cws';

const processor = createMarkdownProcessor({ shikiConfig: { themes, defaultColor: 'dark' } });

export async function readLesson(lesson: Lesson) {
  const mdx = readFileSync('../../packages/academy/' + lesson.mdx, 'utf8');
  const parts = mdx.split(/^## (.+)$/m);
  if (parts.length !== 7 || parts[1] !== 'Task' || parts[3] !== 'Hint' || !parts[5].trim()) {
    throw Error('Unexpected section order in ' + lesson.mdx);
  }
  const md = await processor;
  const [intro, task, hint, rust] = await Promise.all([0, 2, 4, 6].map(async i => (await md.render(parts[i].trim())).code));
  return { intro, task, hint, rust, rustTitle: parts[5] };
}

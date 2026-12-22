import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';
import { sectionKeys, type Section } from './utils/sections';

function pages(section: Section) {
  return defineCollection({
    loader: glob({ base: './src/content/' + section, pattern: '**/[^_]*.{md,mdx}' }),
    schema: z.object({
      title: z.string(),
      description: z.string(),
      order: z.number().default(100),
      label: z.string().optional(),
      draft: z.boolean().default(false),
    }),
  });
}
export const collections = Object.fromEntries(
  sectionKeys.map(key => [key, pages(key)]),
) as Record<Section, ReturnType<typeof pages>>;

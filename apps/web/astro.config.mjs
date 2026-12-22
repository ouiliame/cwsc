import { defineConfig } from 'astro/config';
import { site, base, localLinks } from './site.mjs';
import mdx from '@astrojs/mdx';
import { grammar, themes } from '@cwscript/grammar';
import { prepare } from './scripts/prepare.mjs';

await prepare();
export default defineConfig({
  site,
  base,
  output: 'static',
  publicDir: './.cache/site-public',
  // Pages link to directories. Dynamic files such as /studio/runtime.js
  // must also resolve without a trailing slash on the dev server.
  trailingSlash: 'ignore',
  integrations: [mdx({ remarkPlugins: [localLinks] })],
  devToolbar: { enabled: false },
  markdown: {
    shikiConfig: { langs: [grammar], themes, defaultColor: 'dark' },
  },
});

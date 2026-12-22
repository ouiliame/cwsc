import { execFileSync } from 'node:child_process';
import { readdirSync, unlinkSync } from 'node:fs';

execFileSync('pagefind', ['--site', 'dist'], { stdio: 'inherit' });

// Search.astro uses the JS API. The optional UI bundles also embed translator
// contact details, so keep them out of the static site and Turbo's cache.
for (const file of readdirSync('dist/pagefind')) {
  if (/^pagefind-(?:component-|modular-)?ui\.(?:css|js)$/.test(file)) {
    unlinkSync('dist/pagefind/' + file);
  }
}

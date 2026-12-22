import { resolve } from 'node:path';
import type { BunPlugin } from 'bun';

// antlr4ts expects require("assert") to be callable, and reads
// util.inspect.custom during module initialization. Reuse the compiler shims.
export const antlrBrowser: BunPlugin = {
  name: 'cwscript-antlr',
  setup(build) {
    build.onResolve({ filter: /^(assert|util)$/ }, ({ path }) => ({
      path: resolve(import.meta.dir, '../compiler/scripts', 'antlr-' + path + '.cjs'),
    }));
  },
};

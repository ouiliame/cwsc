import { compileFile, parse, type Compilation } from './compiler';
import catalog from '../../registry/catalog.json';
import { packageLinker } from '../../registry/link';
import type { Release } from '../../registry/format';

export function compile(source: string): Compilation {
  try {
    const unit = parse(source, 'contract.cws');
    packageLinker(
      (name) =>
        (catalog as Release[]).find((r) => r.archive.name === name)?.archive
    )(unit);
    const { files, diagnostics } = compileFile(unit);
    return { files, diagnostics };
  } catch (error) {
    return {
      files: {},
      diagnostics: [
        {
          severity: 'error',
          line: 1,
          column: 1,
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
}

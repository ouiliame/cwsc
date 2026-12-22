import { createFromWasmModule } from '@dprint/formatter';
import { getBuffer } from '@dprint/rustfmt';

const formatter = createFromWasmModule(
  await WebAssembly.compile(await getBuffer())
);
formatter.setConfig({}, { edition: '2021', style_edition: '2021' });

export function formatRust(fileText: string): string {
  return formatter.formatText({ filePath: 'lib.rs', fileText });
}

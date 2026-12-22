import {
  mkdir,
  readFile as read,
  readdir,
  writeFile as write,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

export function readFile(file: string): Promise<string> {
  return read(file, 'utf8');
}

export async function writeFile(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await write(file, text, 'utf8');
}

export async function findFiles(
  cwd: string,
  pattern: RegExp,
  recursive = true
): Promise<string[]> {
  const dir = resolve(cwd);
  const files = await readdir(dir, { recursive });
  return files
    .filter((file) => pattern.test(file))
    .map((file) => join(dir, file));
}

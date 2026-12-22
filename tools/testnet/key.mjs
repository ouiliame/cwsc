import { randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const directory = join(homedir(), '.config', 'cwscript-testnet');
const file = join(directory, 'key');

function checkDirectory() {
  const info = lstatSync(directory);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o777) !== 0o700)
    throw Error('Expected a private testnet directory with mode 0700');
}

export function readKey() {
  checkDirectory();
  const info = lstatSync(file);
  if (!info.isFile() || info.nlink !== 1 || info.uid !== process.getuid() ||
      info.size !== 32 || (info.mode & 0o777) !== 0o600)
    throw Error('Expected a private 32-byte testnet key with mode 0600');
  return readFileSync(file);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(directory, { mode: 0o700, recursive: true });
  checkDirectory();
  writeFileSync(file, randomBytes(32), { mode: 0o600, flag: 'wx' });
  readKey().fill(0);
}

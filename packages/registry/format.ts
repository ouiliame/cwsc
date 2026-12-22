// The CLI, browser bundle and static endpoints all read the same release data.
export type Dependencies = Record<string, string>;
export type Metadata = {
  name: string;
  version: string;
  description: string;
  dependencies: Dependencies;
};
export type Archive = Metadata & {
  files: { 'src/lib.cws': string; 'README.md': string; 'example.cws': string };
};
export type Entry = Metadata & { sha256: string };
export type Release = {
  archive: Archive;
  sha256: string;
  api: string[];
  tests: string[];
  studio: string;
};

// verify.ts places the active version before any retained older archives.
export function activeReleases(releases: Release[]) {
  const result = new Map<string, Release>();
  for (const release of releases) {
    if (!result.has(release.archive.name))
      result.set(release.archive.name, release);
  }
  return [...result.values()];
}

export const packageName = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
export const registryURL = 'https://cwscript.com/packages/registry/';
export const archivePath = ({ name, version }: Metadata) =>
  `archives/${name}-${version}.json`;
export const encode = (value: unknown) => JSON.stringify(value, null, 2) + '\n';

export function registryFiles(releases: Release[]) {
  const files = new Map<string, string>();
  const index = releases.map(({ archive, sha256 }) => {
    const { files: _, ...metadata } = archive;
    files.set(archivePath(archive), encode(archive));
    return { ...metadata, sha256 };
  });
  files.set('index.json', encode(index));
  return files;
}

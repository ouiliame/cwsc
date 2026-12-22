import type { APIRoute } from 'astro';
import { createHash } from 'node:crypto';
import catalog from '../../../../../../packages/registry/catalog.json';
import {
  archivePath,
  registryFiles,
  type Release,
} from '../../../../../../packages/registry/format';

export function getStaticPaths() {
  const files = registryFiles(catalog as Release[]);
  for (const { archive, sha256 } of catalog as Release[]) {
    const bytes = files.get(archivePath(archive))!;
    if (createHash('sha256').update(bytes).digest('hex') !== sha256)
      throw new Error('Stale package digest for ' + archive.name);
  }
  return [...files].map(([file, body]) => ({
    params: { file },
    props: { body },
  }));
}

export const GET: APIRoute = ({ props }) =>
  new Response(props.body, { headers: { 'Content-Type': 'application/json' } });

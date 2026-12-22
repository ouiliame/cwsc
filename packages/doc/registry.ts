import catalog from '../registry/catalog.json';
import { activeReleases, type Release } from '../registry/format';
import { packageLinker } from '../registry/link';
import { parse } from '../compiler/src/compiler';
import { reference } from './index';

export function registryReferences(snapshot = catalog as Release[]) {
  const releases = activeReleases(snapshot);
  const byName = new Map(releases.map(({ archive }) => [archive.name, archive]));
  return releases.map(({ archive }) => {
    const unit = parse(archive.files['src/lib.cws'], archive.name);
    packageLinker((name) => byName.get(name))(unit, archive.dependencies);
    const page = reference(unit);
    return {
      ...page,
      name: archive.name,
      description: [
        archive.description,
        archive.version + ' · ' + page.name,
        page.description,
      ]
        .filter(Boolean)
        .join('\n\n'),
    };
  });
}

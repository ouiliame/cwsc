import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { main } from '../../compiler/src/cli';
import profiles from '../../compiler/src/cli/chains.json';
import catalog from '../artifacts/catalog.json';
import survey from '../../../apps/web/src/content/chains/_checks.json';

// Validate the exact bytes the browser receives. A checker failure is not
// interchangeable with a missing executable or a profile without evidence.
const artifacts = catalog.map(({ id, sha256 }) => ({ id, sha256 }));
assert.deepEqual(artifacts, survey.artifacts, 'Refresh survey hashes after rebuilding the catalog');
for (const profile of profiles) {
  const row = survey.chains.find(c => c.id === profile.id);
  assert(row && row.scope === profile.scope);
  if (!profile.version) {
    assert(row.passes == null);
    continue;
  }
  assert.equal(profile.version, row.version);
  for (const { id } of artifacts) {
    const path = resolve(import.meta.dir, '../artifacts', id + '.wasm');
    assert.equal(await main(['check', '--chain', profile.id, path]), 0, profile.id + '/' + id);
  }
  assert.equal(row.passes, artifacts.length);
}

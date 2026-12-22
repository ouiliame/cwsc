import { expect, test } from 'bun:test';
import { parse } from '../../compiler/src/compiler';
import { reference, markdown } from '..';
import { registryReferences } from '../registry';
import { activeReleases, type Release } from '../../registry/format';
import catalog from '../../registry/catalog.json';

test('docs follow their declaration through inheritance and preserve parameter text', () => {
  const unit = parse(
    `import { Base } from "./base.cws";
    /** The public counter. */
    contract Child extends Base {
      /// The current count.
      query #count() -> U32 { return 42; }
    }`,
    'Child.cws'
  );
  unit.imports.set(
    './base.cws',
    parse(
      `// 🪙
    contract Base {
      /** Counts by account. */
      state {
        /// A saved value.
        n: U32
      }
      /// Sets the value <tag>.
      exec #reset(
        /// Number of events
        value: U32) { let internal = 0; }
    }`,
      'base.cws'
    )
  );
  const page = markdown(reference(unit));
  expect(page).toContain('The public counter.');
  expect(page).toContain('Counts by account.');
  expect(page).toContain('A saved value.');
  expect(page).toContain('The current count.');
  expect(page).toContain('Inherited from Base.');
  expect(page).toContain('**value** Number of events');
  expect(page).not.toContain('<tag>');
  expect(page).not.toContain('internal');
  expect(page).not.toContain('return 42');
  expect(page).not.toContain('///');
});
test('interfaces retain body-less signatures, nested records and fields', () => {
  const page = markdown(
    reference(
      parse(
        'interface Info { query #read(a: Addr) -> struct { count: U32 } }',
        'Info.cws'
      )
    )
  );
  expect(page).toContain('query #read(a: Addr) -> struct { count: U32 }');
});
test('all active registry pages have the verified API in declaration order', () => {
  const pages = registryReferences();
  const releases = activeReleases(catalog as Release[]);
  expect(pages.length).toBeGreaterThan(0);
  expect(pages.map((p) => [p.name, p.api])).toEqual(
    releases.map((r) => [r.archive.name, r.api])
  );
});

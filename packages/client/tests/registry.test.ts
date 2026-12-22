import { expect, test } from 'bun:test';
import Ajv from 'ajv';
import { client } from '..';
import { parse } from '../../compiler/src/compiler';
import { activeReleases, type Release } from '../../registry/format';
import { packageLinker } from '../../registry/link';
import catalog from '../../registry/catalog.json';
import examples from '../../registry/examples.json';

const releases = activeReleases(catalog as Release[]);
for (const { archive } of releases) {
  test(archive.name + ' schema accepts the registry transaction sequence', () => {
    const example = examples[archive.name as keyof typeof examples];
    const unit = parse(archive.files['example.cws'], archive.name);
    packageLinker((name) => releases.find((r) => r.archive.name === name)?.archive)(
      unit,
      { [archive.name]: archive.version }
    );
    const ajv = new Ajv();
    ajv.addSchema(client(unit)!.schema, 'contract');
    function check(key: string, value: unknown) {
      const validate = ajv.getSchema('contract#/definitions/' + key)!;
      const valid = validate(value);
      expect(valid, JSON.stringify(validate.errors)).toBe(true);
    }
    check('InstantiateMsg', example.init);
    for (const call of example.execute) check('ExecuteMsg', call.msg);
    check('QueryMsg', example.query);
    check('Response_' + Object.keys(example.query)[0], example.expected);
  });
}

import { expect, test } from 'bun:test';
import { Chain } from '../engine';
import examples from './examples.json';
import { activeReleases, type Release } from './format';
import catalog from './catalog.json';

for (const { archive, studio } of activeReleases(catalog as Release[])) {
  test(
    archive.name + ' page reproduces the query result on a new chain',
    () => {
      const example = examples[archive.name as keyof typeof examples];
      const chain = new Chain({ height: 1 });
      for (const user of ['alice', 'bob', 'admin'])
        chain.account(user, [{ denom: 'uatom', amount: '1000000' }]);
      const code = chain.storeCode(studio);
      const init = chain.instantiate('alice', code, example.init, {
        funds: 'funds' in example ? example.funds : [],
      });
      expect(init.ok, init.error).toBeTrue();
      for (const call of example.execute) {
        chain.advanceBlock();
        const result = chain.execute(
          call.sender,
          init.address,
          call.msg,
          'funds' in call ? call.funds : []
        );
        expect(result.ok, result.error).toBeTrue();
      }
      const query = chain.query(init.address, example.query);
      expect(query.ok, query.error).toBeTrue();
      expect(query.data).toEqual(example.expected);
    }
  );
}

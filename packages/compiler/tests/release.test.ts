import { compile } from '../src/browser';
import { expect, test } from 'bun:test';
import { chainProfile, chains } from '../src/cli/release';

test('chain names, IDs and verified aliases select the same offline profile', () => {
  expect(chains.filter((p) => p.version)).toHaveLength(23);
  for (const profile of chains) {
    for (const alias of [profile.name, profile.id, ...profile.aliases]) {
      if (profile.version) expect(chainProfile(alias)).toBe(profile);
      else expect(() => chainProfile(alias)).toThrow('no checker profile');
    }
  }
  expect(chainProfile('terra-classic').id).toBe('columbus-5');
  expect(chainProfile('TX').limits?.max_function_locals).toBe(120);
  expect(chainProfile('osmosis').version).toBe('2.2.12');
  expect(() => chainProfile('unknown')).toThrow('Unknown chain');
});

test('text resembling a host API cannot request a capability', () => {
  const text = compile(
    'contract Plain { #instantiate() {} query #text() -> String { return "WasmMsg::Instantiate2 CosmosMsg::Stargate .query_supply("; } }'
  );
  expect(text.diagnostics).toEqual([]);
  expect(text.files['Cargo.toml']).not.toContain('cosmwasm_1_');
  expect(text.files['Cargo.toml']).not.toContain('stargate');
});

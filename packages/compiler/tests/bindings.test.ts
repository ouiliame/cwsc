import { test, expect } from 'bun:test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Chain } from '../../engine';
import { compile } from '../src/browser';

const custom = [
  { create: { subdenom: 'paper' } },
  { remove: { query_id: 7 } },
  {
    register: {
      keys: [{ path: 'bank', key: 'AQI=' }],
      connection: 'connection-0',
      period: 10,
    },
  },
];
for (const pkg of ['neutron', 'osmosis'])
  test(
    pkg + ' uses the same host messages as cosmwasm-std',
    async () => {
      const source =
        readFileSync('bindings/' + pkg + '/src/lib.cws', 'utf8') +
        '\ncontract Adapter extends ' +
        (pkg === 'neutron' ? 'Neutron' : 'Osmosis') +
        ' {}';
      const observed: unknown[] = [];
      const input: string[] = [];
      const swap = {
        routes: [
          { pool_id: 128, token_out_denom: 'uatom' },
          { pool_id: 7, token_out_denom: 'uion' },
        ],
        token_in: { denom: 'uosmo', amount: '1200' },
        minimum: '999',
      };
      const msgs = pkg === 'neutron' ? custom : [{ swap }];
      const plain = new Chain();
      const base = plain.instantiate('owner', plain.storeCode(source), {});
      expect(plain.execute('owner', base.address, msgs[0]).ok).toBeFalse();
      const chain = new Chain(
        {},
        {
          customQuery: (query) => {
            expect(query).toEqual({
              full_denom: { creator_addr: 'alice', subdenom: 'paper' },
            });
            return { denom: 'factory/alice/paper' };
          },
          customMessage: (sender, msg) => {
            observed.push({ custom: msg });
            return sender === 'contract0';
          },
          stargate: (sender, type_url, value) => {
            observed.push({ stargate: { type_url, value } });
            return (
              type_url ===
                '/osmosis.poolmanager.v1beta1.MsgSwapExactAmountIn' &&
              sender === 'contract0'
            );
          },
        }
      );
      const init = chain.instantiate('owner', chain.storeCode(source), {});
      expect(init.ok, init.error).toBeTrue();
      expect(chain.execute('outsider', init.address, msgs[0]).ok).toBeFalse();
      for (const msg of msgs) {
        const tx = chain.execute('owner', init.address, msg);
        expect(tx.ok, tx.error).toBeTrue();
        input.push(JSON.stringify(['execute', msg]));
      }
      if (pkg === 'osmosis') {
        // Independent protobuf fixture built from the pinned poolmanager field numbers.
        expect(observed[0]).toMatchObject({
          stargate: {
            value:
              'Cgljb250cmFjdDASCgiAARIFdWF0b20SCAgHEgR1aW9uGg0KBXVvc21vEgQxMjAwIgM5OTk=',
          },
        });
        const query = { output: { data: 'CgM5OTk=' } };
        const amount = chain.query(init.address, query);
        expect(amount.data).toBe('999');
        observed.push(amount.data);
        input.push(JSON.stringify(['query', query]));
        expect(
          chain.execute('owner', init.address, {
            swap: { ...swap, routes: [] },
          }).ok
        ).toBeFalse();
      }
      if (pkg === 'neutron') {
        const callback = { kv_query_result: { query_id: 23 } };
        expect(chain.execute('owner', init.address, callback).ok).toBeFalse();
        expect(chain.sudo(init.address, callback).ok).toBeTrue();
        expect(chain.sudo(init.address, { bad: {} }).ok).toBeFalse();
        input.push(
          JSON.stringify(['sudo', callback]),
          JSON.stringify(['query', { last_query: {} }])
        );
        const last = chain.query(init.address, { last_query: {} });
        expect(last.data).toBe(23);
        observed.push(last.data);
        const msg = { denom: { creator: 'alice', subdenom: 'paper' } };
        const result = chain.query(init.address, msg);
        expect(result.ok, result.error).toBeTrue();
        observed.push(result.data);
        input.push(JSON.stringify(['query', msg]));
      }
      await compare(
        source,
        pkg === 'neutron' ? 'NeutronQuery' : '',
        input,
        observed
      );
    },
    180000
  );

async function compare(
  source: string,
  request: string,
  input: string[],
  observed: unknown[],
  replies?: unknown[]
) {
  const { files, diagnostics } = compile(source);
  expect(diagnostics).toEqual([]);
  mkdirSync('.cache', { recursive: true });
  const cwd = mkdtempSync(resolve('.cache/adapter-'));
  try {
    files['Cargo.toml'] += '\n[dev-dependencies.serde_json]\nversion="1"\n';
    for (const [file, text] of Object.entries(files))
      await Bun.write(join(cwd, file), text);
    const type = request
      ? 'adapter::adapter::types::' + request
      : 'cosmwasm_std::Empty';
    const driver = readFileSync('tests/fixtures/bindings.rs', 'utf8').replace(
      '// host callback',
      request === 'NeutronQuery'
        ? 'if kind == "sudo" { sudo(deps.as_mut(),env.clone(),from_json(bytes).unwrap()).unwrap(); continue; }'
        : ''
    );
    const fixtures = replies ?? [
      [
        { full_denom: { creator_addr: 'alice', subdenom: 'paper' } },
        { denom: 'factory/alice/paper' },
      ],
    ];
    await Bun.write(
      join(cwd, 'examples/check.rs'),
      'type Request = ' + type + ';\n' + driver
    );
    input.unshift(JSON.stringify(fixtures));
    const result = Bun.spawnSync(
      ['cargo', 'run', '--quiet', '--example', 'check'],
      {
        cwd,
        env: {
          ...process.env,
          CARGO_TARGET_DIR: resolve(
            process.env.CARGO_TARGET_DIR ?? '../../.cache/target'
          ),
        },
        stdin: Buffer.from(input.join('\n') + '\n'),
      }
    );
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    expect(
      result.stdout
        .toString()
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line))
    ).toEqual(observed);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

const rates = {
  denom_oracle_exchange_rate_pairs: [
    {
      denom: 'usei',
      oracle_exchange_rate: {
        exchange_rate: '0.21',
        last_update: '7',
        last_update_timestamp: 37,
      },
    },
  ],
};
const twaps = {
  oracle_twaps: [{ denom: 'usei', twap: '0.22', lookback_seconds: 90 }],
};
const digest =
  'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const scenarios: [
  string,
  string,
  string,
  [object, unknown][],
  [string, object, unknown][],
][] = [
  [
    'sei',
    'Sei',
    'SeiQueryWrapper',
    [
      [{ route: 'oracle', query_data: { exchange_rates: {} } }, rates],
      [
        {
          route: 'oracle',
          query_data: { oracle_twaps: { lookback_seconds: 90 } },
        },
        twaps,
      ],
    ],
    [
      ['query', { rates: {} }, rates],
      ['query', { twaps: { seconds: 90 } }, twaps],
    ],
  ],
  [
    'terra-classic',
    'Classic',
    'TerraQueryWrapper',
    [
      [{ route: 'treasury', query_data: { tax_rate: {} } }, { rate: '0.1' }],
      [
        { route: 'treasury', query_data: { tax_cap: { denom: 'uusd' } } },
        { cap: '30' },
      ],
      [
        { route: 'treasury', query_data: { tax_cap: { denom: 'ukrw' } } },
        { cap: '110' },
      ],
    ],
    [
      [
        'query',
        { deduct: { coin: { amount: '110', denom: 'uusd' } } },
        { amount: '80', denom: 'uusd' },
      ],
      [
        'query',
        { deduct: { coin: { amount: '110', denom: 'ukrw' } } },
        { amount: '10', denom: 'ukrw' },
      ],
    ],
  ],
  [
    'babylon',
    'Babylon',
    'BabylonQuery',
    [
      [
        { btc_tip: {} },
        {
          header_info: {
            header: {
              version: 1,
              prev_blockhash: 'a',
              merkle_root: 'b',
              time: 14,
              bits: 1,
              nonce: 2,
            },
            height: 45,
          },
        },
      ],
      [{ epoch: {} }, { epoch: 5 }],
      [
        { latest_finalized_epoch_info: {} },
        { epoch_info: { epoch_number: 6, last_block_height: 49 } },
      ],
    ],
    [
      ['execute', { save_data: { data: '616263' } }, null],
      ['execute', { save_data: { data: '616263' } }, 'failed'],
      [
        'query',
        { query_data: { data_hash: digest } },
        {
          finalized: true,
          latest_finalized_epoch: '6',
          data: {
            data: '616263',
            btc_height: '45',
            btc_timestamp: '14',
            saved_at_btc_epoch: '5',
          },
        },
      ],
    ],
  ],
];

for (const [pkg, base, request, fixtures, steps] of scenarios)
  test(
    pkg + ' queries agree with the Rust host',
    async () => {
      const source =
        readFileSync('bindings/' + pkg + '/src/lib.cws', 'utf8') +
        '\ncontract Adapter extends ' +
        base +
        ' {}';
      const chain = new Chain(
        {},
        {
          customQuery(key) {
            const response = fixtures.find(([k]) => Bun.deepEquals(k, key));
            if (!response)
              throw Error('Unexpected request ' + JSON.stringify(key));
            return response[1];
          },
        }
      );
      const init = chain.instantiate('owner', chain.storeCode(source), {});
      expect(init.ok, init.error).toBeTrue();
      const actual = [];
      for (const [kind, msg, want] of steps) {
        const result =
          kind === 'query'
            ? chain.query(init.address, msg)
            : chain.execute('owner', init.address, msg);
        const value = result.ok ? result.data : 'failed';
        expect(value, result.error).toEqual(want);
        actual.push(value);
      }
      await compare(
        source,
        request,
        steps.map(([kind, msg]) => JSON.stringify([kind, msg])),
        actual,
        fixtures
      );
    },
    180000
  );

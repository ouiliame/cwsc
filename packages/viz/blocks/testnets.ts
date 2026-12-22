import {
  accent,
  beam,
  contract,
  ink,
  lattice,
  legend,
  place,
  project,
  repeat,
  sheet,
  slab,
  tile,
} from './grid';

type Platform = { id: string; name: string; contracts: string[] };
function building(name: string) {
  const top = () => {
    switch (name) {
      case 'counter':
        return repeat(3, (i) => slab(8, 4, 17 + 6 * i, i === 2 ? 'hot' : 'white'));
      case 'cw20-token':
        return slab(10, 10, 17, 'white') + tile(6, 27, ink);
      case 'terraswap-pair':
        return place(-5, 0, slab(5, 13, 17, 'hot')) + place(5, 0, slab(5, 8, 17, 'white'));
      case 'terraswap-token':
        return slab(8, 5, 17, 'white') + slab(8, 5, 23, 'hot');
      case 'member-group':
        return repeat(3, (i) => place(...project(5 * (i - 1), 0), slab(3, 7, 17, 'white')));
      case 'group-voting':
        return beam(15, 6, 12, 17, 'white');
      case 'single-choice':
        return slab(9, 7, 17, 'white') + beam(9, 2, 2, 24, 'dark');
      default:
        return slab(10, 8, 17, 'white') + slab(7, 9, 25, 'hot');
    }
  };
  return contract(13, 8) + top();
}
export function platforms(chains: Platform[], selected: string) {
  const width = 480 / chains.length;
  return sheet(
    204,
    'CWScript testnet contracts',
    chains.map((c) => c.name + ' has ' + c.contracts.length + ' contracts').join('. ') + '.',
    lattice(20, 46, 16, 13) +
      chains
        .map(({ id, name, contracts }, index) => {
          const side = Math.ceil(Math.sqrt(contracts.length)),
            pitch = 61 / side;
          // Paint back to front, leaving the nearest point clear on a partial deck.
          const sites = contracts
            .map((name, i) => {
              const x = (i % side) - (side - 1) / 2,
                y = Math.floor(i / side) - (Math.ceil(contracts.length / side) - 1) / 2;
              return { name, at: project(pitch * x, pitch * y, 12) };
            })
            .sort((a, b) => a.at[1] - b.at[1]);
          return place(
            (index + 0.5) * width,
            103,
            slab(69, 6, 0, id === selected ? 'hot' : 'dark') +
              slab(68, 6, 6) +
              tile(64, 12) +
              sites
                .map(({ name, at }) =>
                  place(
                    ...at,
                    '<g data-building="' +
                      name +
                      '"' +
                      (id === selected ? ' data-current=""' : '') +
                      '>' +
                      building(name) +
                      '</g>',
                  ),
                )
                .join('') +
              legend(0, 61, name, contracts.length + ' contracts', id === selected ? accent : ink),
          );
        })
        .join(''),
  );
}

// The disclosure retains the complete response, including IBC denominations.
export function shortAnswer(value: unknown): string {
  if (typeof value === 'string') return value.length > 24 ? value.slice(0, 7) + '…' + value.slice(-6) : value;
  if (value && typeof value === 'object') {
    const fields = Object.entries(value);
    if (fields.length === 1) return fields[0][0] + ' ' + fields[0][1];
    if ('assets' in value && Array.isArray(value.assets) && 'total_share' in value)
      return (
        value.assets
          .map(
            (a) =>
              a.amount +
              ' ' +
              (a.info?.native_token?.denom?.startsWith('ibc/') ? 'IBC' : a.info?.native_token?.denom),
          )
          .join('\n') +
        '\n' +
        value.total_share +
        ' shares'
      );
  }
  return JSON.stringify(value) ?? 'No result';
}

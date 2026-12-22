import { readFileSync } from 'node:fs';

// Keep the picker and the CLI examples on the same source files.
export const contracts = [
  ['Counter', 'counter/src/Counter'],
  ['Atomic swap', 'atomic-swap/src/AtomicSwap'],
  ['CW20 token', 'cw20-token/src/CW20Token'],
  ['CW721 NFT', 'cw721-nft/src/CW721Nft'],
  ['Name service', 'nameservice/src/Nameservice'],
  ['CW1 whitelist', 'whitelist/src/CW1Whitelist'],
  ['Terraswap token', 'terraswap/src/TerraswapToken'],
].map(([label, file]) => ({
  label,
  name: file.split('/').pop(),
  text: readFileSync('../../contracts/examples/' + file + '.cws', 'utf8').trimEnd(),
}));

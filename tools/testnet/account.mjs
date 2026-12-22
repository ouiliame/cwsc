import { DirectSecp256k1Wallet } from '@cosmjs/proto-signing';
import { readKey } from './key.mjs';
import { head, network, requireChain } from './public.mjs';

export async function account(id) {
  const { prefix } = network(id);
  const wallet = await DirectSecp256k1Wallet.fromKey(readKey(), prefix);
  const [user] = await wallet.getAccounts();
  return {
    address: user.address,
    signer: {
      getAccounts: () => wallet.getAccounts(),
      signDirect(address, doc) {
        requireChain(id, doc.chainId);
        return wallet.signDirect(address, doc);
      },
    },
  };
}

export async function fund(id, address) {
  const { faucet, claim } = network(id);
  console.log(id, address, faucet);
  if (!claim) return console.log('Manual faucet verification required.');
  await head(id);
  let url = claim;
  if (id === 'mantra-dukong-1') {
    const settings = await (await fetch(faucet + 'config.json', { redirect: 'error' })).json();
    if (!settings.web2enabled || settings.siteKey || settings.difficulty !== 0 ||
        !settings.blockchains.includes(id)) throw Error('Manual faucet verification required');
    url += address;
  }
  const result = await fetch(url, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address }),
  });
  if (!result.ok) throw Error('Faucet HTTP ' + result.status);
  const body = await result.json();
  console.log(body.txHash ?? body.txhash ?? body.result?.txhash ?? 'Check the account balance.');
}

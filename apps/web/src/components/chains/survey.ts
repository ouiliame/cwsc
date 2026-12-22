import { chains, artifacts, date } from '@/content/chains/_checks.json';
import { href } from '@/utils/site';

export const checked = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'long', timeZone: 'UTC',
}).format(new Date(date));
export const count = artifacts.length;
export const groups = {
  matched: 'Matched chain configurations',
  proxy: 'Comparison builds',
  historical: 'Historical chain versions',
  stale: 'Outdated chain observations',
  unavailable: 'Unverified Wasm configuration',
  inapplicable: 'Different or missing Wasm runtime',
};
export type Network = typeof chains[number];
export const chainUrl = (slug: string) => href('chains/' + slug + '/');
export const results = (row: Network) => row.passes == null ? 'No test' : row.passes + ' of ' + count;

// A chain-specific dependency remains relevant even when the static checker accepts the file.
export const notes: Record<string, string> = {
  osmosis: 'A swap through the Osmosis pool manager needs the chain’s route messages. The offline checker cannot tell whether the pool accepts a particular trade.',
  neutron: 'Neutron adds interchain queries to its version of the Wasm module. The balance contract needs a registration ID before it can read updates from another chain.',
  injective: 'The release tag points to a private build. Its list of supported features could not be verified. The spot order port has a separate check against the older v1.20.3 application.',
  sei: 'Sei uses its own virtual machine. The release files pass a comparison with the public 1.5.11 checker. The result cannot establish how the Sei fork executes them. Proposal 115 closed uploads and new instances.',
  terra: 'The TerraSwap router can call pools using ordinary Wasm messages. Creating a new token denomination requires a separate Terra token factory message.',
  juno: 'The sample allowed execution of existing contracts but closed ordinary uploads and new instances. The participation example reads voting power from Juno. DAO DAO reads it from a group contract.',
  stargaze: 'The registry marks stargaze-1 as retired. The checker uses an earlier release. The SG721 example preserves collection operations and uses a separate Cosmos Hub comparison.',
  archway: 'Both public endpoints stopped at block 18,751,633 on December 17. The observed version and upload rules may be out of date. Archway rewards queries need their own bindings.',
  secret: 'Secret uses encrypted inputs and a code hash in its compute module. A standard CosmWasm file check cannot establish compatibility with that interface.',
  babylon: 'The application lists its features publicly but uses a private virtual machine build. The public substitute cannot verify the Bitcoin tip and epoch queries used by the storage contract.',
  xion: 'The registry calls this network Verona. Its chain ID still contains XION. The public v34.0.0 source differs from the sampled security build. The treasury needs the fee allowance service.',
  mantra: 'Changing the fee collector’s owner uses ordinary contract messages. A token transfer hook also needs the chain’s token factory to call the contract.',
  nibiru: 'Nibiru maintains its own Wasm module and virtual machine. The comparison uses the published feature list with an upstream checker. The chain restricts which message types a contract may send.',
  coreum: 'TX keeps the Coreum chain ID and message names. Its limit of 120 local variables per function matters even for a contract that uses only standard Wasm features.',
  persistence: 'The node reported different dependencies from the public source. The comparison uses public defaults. A liquid staking query also needs permission to call the relevant chain service.',
  thorchain: 'The node supplied no dependency list. The comparison uses release v3.22.0. THORChain requires operator approval for Rujira uploads even though the general upload setting said Everybody.',
  provenance: 'The sampled chain uses a modified Wasm module. Operations on assets managed by the marker module require permissions beyond the ability to upload a contract.',
  chihuahua: 'The sampled node accepted ordinary code uploads. Scheduling staking rewards requires the chain’s token factory, while the prediction contract takes prices from an operator.',
  migaloo: 'The registry listed this chain as live, but the survey found no recent block. The public release registers a token factory plugin. Its live methods remain unverified.',
  axelar: 'Axelar substitutes private versions of the Wasm module and virtual machine. The comparison uses public builds. Both uploads and the default permission to create instances were restricted.',
  dydx: 'The sampled application had no standard Wasm module. There is no target for a CWScript contract in this configuration.',
  oraichain: 'The public v0.42.4 release predates the node’s v0.50.17-rc.2 build. The comparison uses the older feature list. Custom query support on the sampled node remains unknown.',
  kujira: 'The survey found no recent block at the sampled endpoints. This result covers a historical release and cannot establish whether the network is still producing blocks.',
  'terra-classic': 'The historical contract reads a tax rate and a cap before sending coins. The simulation supplies both values locally. The source definitions alone cannot establish the network’s tax policy.',
  cosmoshub: 'The sampled Gaia v29.2.0 release supplied a binary only. The comparison uses public source. The collection example relies on standard Wasm operations and has no Stargaze module dependency.',
  union: 'The node reported a build with local modifications. Its feature list may differ from the public code. A cross-chain contract also depends on the messages its communication module accepts.',
};
export { chains };

import { atomicSwap } from '../../../../../packages/viz/blocks/atomic-swap';
import { cw20 } from '../../../../../packages/viz/blocks/cw20';
import { nftEscrow } from '../../../../../packages/viz/blocks/nft-escrow';
import { linearStream } from '../../../../../packages/viz/blocks/linear-stream';
import { liquidHub } from '../../../../../packages/viz/blocks/liquid-hub';
import { Chain } from '../../generated/engine.mjs';
import type { Bundle, Engine } from '../../../../../packages/viz';
import type { Panel } from '../../../../../packages/viz/blocks/experiment';
import { workshop } from '../../../../../packages/viz/blocks/dao-dao';
import { anchor, anchorBid } from '../../../../../packages/viz/blocks/anchor';
import { mars } from '../../../../../packages/viz/blocks/mars';
import { multisig } from '../../../../../packages/viz/blocks/cw3';
import { mirror } from '../../../../../packages/viz/blocks/mirror';
import { routeMarket, deposits, spread } from '../../../../../packages/viz/blocks/terraswap';

export const sources = {
  'atomic-swap': 'packages/viz/scenarios/atomic-swap.scenario.json',
  'cw20': 'packages/viz/scenarios/cw20.scenario.json',
  'nft-escrow': 'contracts/ports/classics/market/scenario.json',
  'linear-stream': 'contracts/ports/classics/stream/scenario.json',
  'liquid-hub': 'contracts/ports/classics/hub/scenario.json',
  'dao-dao': 'contracts/ports/dao-dao/dao-dao.cwfiddle.json',
  anchor: 'contracts/ports/anchor/scenario.json',
  'anchor-bid': 'contracts/ports/anchor/bid.scenario.json',
  'mars-credit': 'contracts/ports/credit/scenario.json',
  'fixed-multisig': 'contracts/ports/classics/cw3/scenario.json',
  'mirror-mint': 'contracts/ports/classics/mirror/scenario.json',
  'terraswap-route': 'contracts/ports/amm/terraswap/scenario.json',
  terraswap: 'packages/viz/scenarios/terraswap.scenario.json',
};
export type Source = keyof typeof sources;
export const sourceFor = (id:string):Source => {
  if(id.startsWith('hub-')) return 'liquid-hub';
  if(id.startsWith('stream-')) return 'linear-stream';
  if(id.startsWith('nft-')) return 'nft-escrow';
  if(id.startsWith('cw20-')) return 'cw20';
  if(id.startsWith('atomic-')) return 'atomic-swap';
  if(id.startsWith('dao-')) return 'dao-dao';
  if(id.startsWith('anchor-')) return id==='anchor-bid'?'anchor-bid':'anchor';
  if(id.startsWith('mars-')) return 'mars-credit';
  if(id.startsWith('cw3-')) return 'fixed-multisig';
  if(id.startsWith('mirror-')) return 'mirror-mint';
  if(id==='terra-spread') return 'terraswap';
  return 'terraswap-route';
};
export type Factory = (source:Source) => Promise<Record<string,Panel>>;
export function experiments(load:(source:Source)=>Promise<Bundle | {chains:{log:string}[]}>,
  release:(bundle:Bundle)=>Promise<Engine>): Factory {
  const cache = new Map<Source,Promise<Record<string,Panel>>>();
  async function create(source:Source){
    const bundle=await load(source);
    if('chains' in bundle) return workshop(Chain.importJSON(bundle.chains[0].log));
    if(bundle.scenario.id!==source)throw Error('Unexpected contract bundle');
    switch(source){
      case 'atomic-swap':return atomicSwap(await release(bundle),bundle);
      case 'cw20':return cw20(await release(bundle),bundle);
      case 'nft-escrow':return nftEscrow(new Chain(),bundle);
      case 'linear-stream':return linearStream(new Chain(),bundle);
      case 'liquid-hub':return liquidHub(new Chain(),bundle);
      case 'anchor':return anchor(new Chain(),bundle);
      case 'anchor-bid':return anchorBid(new Chain(),bundle);
      case 'mars-credit':return mars(new Chain(),bundle);
      case 'fixed-multisig':return multisig(new Chain(),bundle);
      case 'mirror-mint':return mirror(new Chain(),bundle);
      case 'terraswap':return spread(await release(bundle),bundle);
      case 'terraswap-route':return {...routeMarket(new Chain(),bundle),...deposits(new Chain(),bundle)};
      default:throw Error('Missing Workshop session');
    }
  }
  return source=>{
    if(!cache.has(source))cache.set(source,create(source).catch(e=>{cache.delete(source);throw e;}));
    return cache.get(source)!;
  };
}

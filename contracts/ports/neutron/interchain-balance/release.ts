import { resolve } from 'node:path';
import { release, checkChain, chainProfile } from '../../../../packages/compiler/src/cli/release';
const root = import.meta.dir;
const target = resolve(process.env.CARGO_TARGET_DIR ?? resolve(root, '../../../../.cache/target'));
const path = await release(resolve(root, 'neutron-balance'), target);
checkChain(chainProfile('neutron-1'), [path]);

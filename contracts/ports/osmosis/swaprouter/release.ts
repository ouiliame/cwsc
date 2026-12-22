import { resolve } from 'node:path';
import { release, checkChain, chainProfile } from '../../../../packages/compiler/src/cli/release';
const root = import.meta.dir;
const target = resolve(process.env.CARGO_TARGET_DIR ?? resolve(root, '../../../../.cache/target'));
const path = await release(resolve(root, 'osmosis-router'), target);
checkChain(chainProfile('osmosis-1'), [path]);

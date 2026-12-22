import assert from 'node:assert/strict';
import { join } from 'node:path';
import { bundleFiddle } from '../../cosmoshub/stake-lock/bundle';
import config from '../treasury/fiddle.json';
import send from './fiddle.json';

const read = (path: string) => Bun.file(join(import.meta.dir, path)).text();
const treasury = await read('../treasury/src/Treasury.cws');
const source =
  (await read('bindings/src/lib.cws')) +
  '\n' +
  (await read('src/PlatformSend.cws')).replace(/^import .*\n/, '');
const { session, page } = await bundleFiddle(import.meta.dir);
const lab = session(treasury, config);
assert(lab.initial.ok, lab.initial.result);
const revoke = () =>
  lab.run('exec/revoke_allowance', 'bob', { grantee: 'bob' }, []);
assert(!revoke().ok);
assert(lab.run('exec/accept_admin', 'bob', {}, []).ok);
assert(revoke().ok);
const request = config.args['exec/deploy_fee_grant'];
assert(!lab.run('exec/deploy_fee_grant', 'bob', request, []).ok);
const deploy = lab.run('exec/deploy_fee_grant', 'alice', request, []);
assert(deploy.ok, deploy.result);
assert.match(
  lab.run('query/grant_config_page', 'bob', { limit: 1 }, []).result,
  /\["\/send"\]/,
);
const transfer = session(source, send);
assert(transfer.initial.ok, transfer.initial.result);
assert(
  !transfer.run('exec/forward', 'alice', {}, [{ denom: 'uaaa', amount: '251' }])
    .ok,
);
assert.match(transfer.run('query/submitted', 'alice', {}, []).result, /"0"/);
const ok = transfer.run(
  'exec/forward',
  'alice',
  {},
  send.funds['exec/forward'],
);
assert(ok.ok, ok.result);
assert.match(transfer.run('query/submitted', 'alice', {}, []).result, /"250"/);
await page(
  '../treasury',
  'XION treasury administrator',
  'Alice proposed Bob as admin. Try revoking the mock allowance as Bob. Run accept_admin and retry. The mock checks the message bytes and keeps a fixed permission record. It skips URL and metadata validation.',
  treasury,
  config,
  'exec/revoke_allowance',
);
await page(
  '.',
  'XION platform transfer',
  'Forward 250 mock units to Bob and query submitted. The local host accepts the encoded request. It does not charge a platform fee or credit Bob.',
  source,
  send,
  'exec/forward',
);

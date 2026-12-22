import { evaluate } from './checks.ts';
import { lessons } from '@cwscript/academy';

const reports = Object.fromEntries(lessons.map(({ id, starter, checks, companions }) => {
  const report = evaluate({source: starter, checks, companions});
  if ('error' in report) throw Error(id + ' ' + report.error);
  // Receipts already contain every step. Keep a single copy of each trace.
  report.chain.transactions = [];
  return [id,report];
}));
await Bun.write(Bun.stdout, JSON.stringify(reports));

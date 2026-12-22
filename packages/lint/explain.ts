// The web workspace types Markdown as an MDX component. Bun bundles these
// pages as plain text, including in the standalone CLI.
import './rules.d.ts';
import address from './rules/unchecked-address.md' with { type: 'text' };
import comparison from './rules/discarded-comparison.md' with { type: 'text' };
import zero from './rules/zero-divisor.md' with { type: 'text' };
import scan from './rules/unbounded-scan.md' with { type: 'text' };
import type { Rule } from '.';

export const explanations: Record<Rule, string> = {
  'unchecked-address': address,
  'discarded-comparison': comparison,
  'zero-divisor': zero,
  'unbounded-scan': scan,
};

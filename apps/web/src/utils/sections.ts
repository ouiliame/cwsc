export const sections = {
  start: 'Introduction',
  learn: 'Tutorials and examples',
  cookbook: 'Cookbook',
  security: 'Security',
  language: 'Language reference',
  build: 'Build and deploy',
  chains: 'Chain checks',
  ports: 'Contract ports',
  casebook: 'Casebook',
  tools: 'Tools',
  design: 'Design and compiler',
  inception: 'Language history',
  handbook: 'Handbook',
  roadmap: 'Roadmap',
  changelog: 'Changelog',
  department: 'Department',
  status: 'Compiler status',
  credits: 'Contributors',
  // The original collections keep their public URLs.
  examples: 'Examples',
  compiler: 'Compiler',
  playground: 'Playground',
} as const;

export type Section = keyof typeof sections;
export const sectionKeys = Object.keys(sections) as Section[];
export const toolLinks = [
  ['CWFiddle', 'studio'], ['CWSimulate', 'tools/cwsimulate'], ['Explorer', 'explorer'],
  ['Packages', 'packages'], ['Editors', 'tools/editors'], ['Rust playground', 'playground'],
];

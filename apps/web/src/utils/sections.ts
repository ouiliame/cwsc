export const sections = {
  start: 'Introduction',
  learn: 'Tutorials and examples',
  language: 'Language reference',
  build: 'Build and deploy',
  chains: 'Chain checks',
  ports: 'Contract ports',
  tools: 'Tools',
  design: 'Design and compiler',
  inception: 'Language history',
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

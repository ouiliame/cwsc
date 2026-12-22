export const sections = {
  learn: 'Learn',
  language: 'Language',
  examples: 'Examples',
  design: 'Design',
  inception: 'Inception',
  compiler: 'Compiler',
  playground: 'Playground',
  status: 'Status',
  credits: 'Credits',
} as const;

export type Section = keyof typeof sections;
export const sectionKeys = Object.keys(sections) as Section[];

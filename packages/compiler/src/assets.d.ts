declare module '*.cws' {
  const source: string;
  export default source;
}

declare module '@iarna/toml/stringify' {
  export { stringify as default } from '@iarna/toml';
}

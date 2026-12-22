export type Issue = {
  file?: string;
  severity: 'error' | 'warning' | 'info' | 'hint';
  message: string;
  line: number;
  column: number;
};

export type Compilation = {
  files: Record<string, string>;
  diagnostics: Issue[];
};

export declare function compile(source: string): Compilation;

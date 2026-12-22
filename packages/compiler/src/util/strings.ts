export function isSnakeCase(s: string): boolean {
  return /^(#|\$)?[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(s);
}

export function isPascalCase(s: string): boolean {
  return /^(#|\$)?[A-Z][a-zA-Z0-9]*$/.test(s);
}

export function isCapitalSnake(s: string): boolean {
  return /^[A-Z][A-Z0-9]*(_[A-Z][A-Z0-9]*)*$/.test(s);
}

export function snakeToPascal(s: string): string {
  return s
    .split('_')
    .map((x) => x[0].toUpperCase() + x.slice(1))
    .join('');
}

export function pascalToSnake(s: string): string {
  // Keep acronyms and their numeric suffixes together (CW20Token, HTTPServer).
  return s
    .replace(/([A-Z])([A-Z][a-z])/g, '$1_$2')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase();
}

export function pascalToKebab(s: string): string {
  return pascalToSnake(s).replace(/_/g, '-');
}

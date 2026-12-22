import type { CWScriptParser } from '../grammar/CWScriptParser';
import type { Token } from 'antlr4ts';

// ANTLR lists every possible start of an expression, including keywords
// that are legal as field names. Use the surrounding tokens for common edits.
export function syntaxProblem(
  parser: CWScriptParser,
  token: Token,
  raw: string
) {
  const here = token.text;
  // The parser can rewind after a failed prediction. Work backwards from
  // the actual error token, skipping whitespace and comments.
  let previous: string | undefined;
  for (let i = token.tokenIndex - 1; i >= 0; i--) {
    const before = parser.inputStream.get(i);
    if (before.channel === 0) {
      previous = before.text;
      break;
    }
  }
  if ([';', '}', '<EOF>'].includes(here ?? '')) {
    if (previous === 'return')
      return 'Missing return value. Write return followed by an expression, for example return 0;';
    if (previous === '=')
      return 'Missing value after =. Write an expression such as 0 before the end of the statement.';
    if (previous === ':')
      return 'Missing type after the colon. Specify a type such as U32 or String.';
  }
  if (here === '<EOF>' && (previous === '{' || raw.includes("'}'")))
    return 'Unclosed block. Add } after the last statement or declaration.';
  if (here === '}' && raw.includes('<EOF>'))
    return 'Unexpected }. Remove the extra brace or open the block with {.';
  if (here === '{' && raw.includes("')'"))
    return 'Unclosed parameter list. Add ) before the opening brace.';
  if (
    previous &&
    here &&
    /^[a-z_]\w*$/.test(previous) &&
    /^[A-Z]\w*$/.test(here) &&
    (raw.includes('state {') || raw.includes("':'"))
  )
    return `Missing colon after ${previous}. Write ${previous}: ${here}.`;
  if (here === '-' && ['=', 'return'].includes(previous ?? ''))
    return 'Unary minus is unsupported. For a signed Int, write 0 - n.';
  if (raw.length > 150)
    return `Unexpected ${here}. Check the preceding expression and its closing delimiters.`;
  return raw;
}

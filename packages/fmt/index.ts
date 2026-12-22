import { CharStreams, CommonTokenStream, ParserRuleContext, Token } from 'antlr4ts';
import { CWScriptLexer as L } from '../compiler/src/grammar/CWScriptLexer';
import { CWScriptParser as P } from '../compiler/src/grammar/CWScriptParser';
import { CWSSyntaxErrorListener } from '../compiler/src/parser/CWScriptParser';

export interface FormatOptions {
  tabSize?: number;
  insertSpaces?: boolean;
  finalNewline?: boolean;
}

function lex(text: string, errors: CWSSyntaxErrorListener) {
  const lexer = new L(CharStreams.fromString(text));
  lexer.removeErrorListeners();
  lexer.addErrorListener(errors);
  return lexer;
}

// A block, a record and a destructuring pattern all use braces. Only a
// statement block needs a line break after every statement.
function layout(root: ParserRuleContext) {
  const line = new Set<number>();
  const tight = new Set<number>();
  const tightAfter = new Set<number>();
  const space = new Set<number>();
  const identifiers = new Set<number>();
  function visit(node: ParserRuleContext) {
    const start = node.start.tokenIndex;
    const end = node.stop?.tokenIndex ?? start;
    switch (node.ruleIndex) {
      case P.RULE_ident:
        identifiers.add(end);
        break;
      case P.RULE_stmt:
      case P.RULE_stateDefn:
      case P.RULE_annotation:
        line.add(start);
        break;
      case P.RULE_block:
      case P.RULE_stateBlockDefn:
        line.add(node.getToken(L.RBRACE, 0).symbol.tokenIndex);
        break;
      case P.RULE_barsParamList:
        tightAfter.add(start);
        tight.add(end);
        break;
      case P.RULE_namedArg:
        tight.add(node.getToken(L.EQ, 0).symbol.tokenIndex);
        tightAfter.add(node.getToken(L.EQ, 0).symbol.tokenIndex);
        break;
      case P.RULE_tupleExpr_:
      case P.RULE_brackIdentList:
        space.add(start);
        break;
    }
    for (const child of node.children ?? [])
      if (child instanceof ParserRuleContext) visit(child);
  }
  visit(root);
  return { line, tight, tightAfter, space, identifiers };
}

const opens = new Set([L.LBRACE, L.H_LBRACE, L.LBRACK, L.LPAREN]);
const closes = new Set([L.RBRACE, L.RBRACK, L.RPAREN]);
const left = new Set([
  L.COMMA,
  L.SEMI,
  L.DOT,
  L.D_COLON,
  L.COLON,
  L.BANG,
  L.QUEST,
  L.RPAREN,
  L.RBRACK,
]);
const right = new Set([L.LPAREN, L.LBRACK, L.DOT, L.D_COLON, L.AT]);
const suffix = new Set([
  L.Ident,
  L.DollarIdent,
  L.HashIdent,
  L.EscapedIdent,
  L.PercentIdent,
  L.H_INSTANTIATE,
  L.RPAREN,
  L.RBRACK,
  L.BANG,
  L.MIGRATE,
  L.SUDO,
  L.REPLY,
  L.EVENT,
]);

function print(
  text: string,
  tokens: Token[],
  rules: ReturnType<typeof layout>,
  options: FormatOptions
) {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const unit = options.insertSpaces === false ? '\t' : ' '.repeat(options.tabSize ?? 2);
  let depth = 0,
    result = '',
    breaks = 0;
  let prev: Token | undefined;
  for (const token of tokens) {
    const t = token.type,
      i = token.tokenIndex;
    if (t === L.WS) {
      if (token.text === '\n') breaks++;
      continue;
    }
    const p = prev?.type;
    if (closes.has(t)) depth--;
    if (prev && p !== undefined) {
      const empty = (p === L.LBRACE || p === L.H_LBRACE) && t === L.RBRACE;
      // DOC_LINE_COMMENT owns its terminator, including just the CR in CRLF.
      const endsLine = prev.text!.endsWith('\n');
      if (breaks || endsLine || (!empty && rules.line.has(i))) {
        if (prev.text!.endsWith('\r')) {
          result += '\n';
          breaks = Math.max(0, breaks - 1);
        }
        const continued = endsLine || prev.text!.endsWith('\r');
        result +=
          newline.repeat(continued ? Math.min(breaks, 1) : Math.min(breaks || 1, 2)) +
          unit.repeat(depth);
      } else if (
        token.channel === Token.HIDDEN_CHANNEL ||
        prev.channel === Token.HIDDEN_CHANNEL ||
        p === L.DOC_BLOCK_COMMENT
      ) {
        result += ' ';
      } else if (
        !empty &&
        !left.has(t) &&
        !right.has(p) &&
        !rules.tight.has(i) &&
        !rules.tightAfter.has(prev.tokenIndex)
      ) {
        const call =
          (t === L.LPAREN || t === L.LBRACK) &&
          (suffix.has(p) || rules.identifiers.has(prev.tokenIndex)) &&
          !rules.space.has(i);
        if (!call) result += ' ';
      }
    }
    result += token.text;
    if (opens.has(t)) depth++;
    prev = token;
    breaks = 0;
  }
  if (prev?.type === L.LINE_COMMENT && prev.text!.startsWith('///')) return result;
  if (result && (options.finalNewline !== false || text.endsWith('\n')))
    result += newline;
  return result;
}

/** Refuse recovered syntax and any change to a non-whitespace token. */
export function format(text: string, options: FormatOptions = {}) {
  const errors = new CWSSyntaxErrorListener();
  const stream = new CommonTokenStream(lex(text, errors));
  const parser = new P(stream);
  parser.removeErrorListeners();
  parser.addErrorListener(errors);
  const tree = parser.sourceFile();
  const issue = errors.diagnostics[0];
  if (issue)
    throw Error(
      `${issue.range.start.line + 1}:${issue.range.start.character + 1}: ${issue.message}`
    );
  const tokens = stream.getTokens().filter((t) => t.type !== Token.EOF);
  const next = print(text, tokens, layout(tree), options);
  if (text === next) return text;
  const before = tokens.filter((t) => t.type !== L.WS);
  const after = lex(next, errors)
    .getAllTokens()
    .filter((t) => t.type !== L.WS);
  if (
    errors.diagnostics.length ||
    before.length !== after.length ||
    before.some(
      (token, i) => token.type !== after[i].type || token.text !== after[i].text
    )
  )
    throw Error('Formatting would change a token. The source was left unchanged.');
  return next;
}

import { CharStreams } from 'antlr4ts'
import { CWScriptLexer as Lexer } from '../../../packages/compiler/src/grammar/CWScriptLexer'
import { CWScriptParser } from '../../../packages/compiler/src/parser/CWScriptParser'

function tokens(text) {
  const lexer = new Lexer(CharStreams.fromString(text))
  lexer.removeErrorListeners()
  return lexer.getAllTokens().filter((token) => token.type !== Lexer.WS)
}

const opens = new Set(['{', '#{', '(', '['])
const closes = new Set(['}', ')', ']'])

// Only indent existing lines. A comment, quoted identifier or literal can
// span lines. Leave its interior (including leading whitespace) byte-for-byte.
function indent(text, stream, unit) {
  const lines = text.split('\n')
  let depth = 0,
    through = 0
  for (const token of stream) {
    const word = token.text
    if (closes.has(word)) depth--
    if (depth < 0) return text
    if (token.line > through) {
      lines[token.line - 1] = unit.repeat(depth) + lines[token.line - 1].replace(/^[ \t]+/, '')
    }
    const segments = word.split('\n')
    through = token.line + segments.length - 1 - Number(word.endsWith('\n'))
    if (opens.has(word)) depth++
  }
  return lines.join('\n')
}

// src/cwsfmt.ts only prints some AST node kinds. Never reconstruct an entire
// buffer from that visitor. Equality includes hidden tokens such as comments.
export function format(text, { insertSpaces, tabSize }) {
  if (CWScriptParser.parse(text).diagnostics.length) return text
  const unit = insertSpaces ? ' '.repeat(tabSize) : '\t'
  const before = tokens(text)
  const next = indent(text, before, unit)
  if (next === text) return text
  const after = tokens(next)
  if (
    before.length !== after.length ||
    before.some((t, i) => t.type !== after[i].type || t.text !== after[i].text)
  )
    return text
  return indent(next, after, unit) === next ? next : text
}

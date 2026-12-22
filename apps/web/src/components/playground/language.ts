import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { Tag, tags as t } from '@lezer/highlight';

const fail = Tag.define();
const call = Tag.define();

export const palette = syntaxHighlighting(HighlightStyle.define([
  { tag: [t.keyword, t.modifier], color: 'var(--cws-keyword)' },
  { tag: t.operator, color: 'var(--cws-operator)' },
  { tag: fail, color: 'var(--cws-fail-aa)', fontWeight: 'var(--cws-fail-weight)' },
  { tag: call, color: 'var(--cws-special-call)', fontWeight: 'var(--cws-special-call-weight)' },
  { tag: t.propertyName, color: 'var(--cws-property)' },
  { tag: [t.number, t.bool, t.atom, t.constant(t.variableName)], color: 'var(--cws-constant)' },
  { tag: [t.typeName, t.className], color: 'var(--cws-type)' },
  { tag: [t.string, t.character], color: 'var(--cws-string)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName, t.annotation],
    color: 'var(--cws-function)', fontStyle: 'var(--cws-function-style)' },
  { tag: t.comment, color: 'var(--cws-comment-aa)', fontStyle: 'var(--cws-comment-style)' },
  { tag: [t.punctuation, t.meta], color: 'var(--cws-punctuation)' },
]));

// Astro passes the site's TextMate rules without the Node-only theme loader.
// Sticky matches see the whole line, including the dot before a field name.
const scopes: Record<string, string> = {
  'comment.line.double-slash': 'lineComment',
  'string.quoted.single': 'string',
  'string.quoted.double': 'string',
  'constant.language': 'atom',
  'constant.numeric': 'number',
  'keyword.special-call': 'cwsCall',
  'keyword.fail': 'cwsFail',
  'meta.type.annotation': 'annotation',
  'keyword.control': 'keyword',
  'keyword.operator': 'operator',
  'entity.name.function': 'variableName.function',
  'entity.name.type': 'typeName',
  'variable.other.property': 'propertyName',
  punctuation: 'punctuation',
};

type Pattern = { name: string; match?: string; begin?: string; end?: string };

export function cwscript(patterns: Pattern[]) {
  const rules = patterns.map(({ name, match, begin, end }) => ({
    re: new RegExp(match ?? begin!, 'y'),
    token: scopes[name.replace(/\.cwscript$/, '')],
    end: end && new RegExp(end, 'g'),
  }));
  return StreamLanguage.define({
    name: 'cwscript',
    tokenTable: { cwsCall: call, cwsFail: fail },
    startState: () => ({ depth: 0, block: null as RegExp | null }),
    token(stream, state) {
      if (!state.block) {
        if (stream.eatSpace()) return null;
        for (const { re, token, end } of rules) {
          re.lastIndex = stream.pos;
          if (!re.test(stream.string)) continue;
          stream.pos = re.lastIndex;
          if (end) {
            state.block = end;
            break;
          }
          if (token === 'punctuation') {
            if ('({['.includes(stream.current())) state.depth++;
            if (/[)}\]]/.test(stream.current())) state.depth = Math.max(0, state.depth - 1);
          }
          return token;
        }
      }
      if (state.block) {
        state.block.lastIndex = stream.pos;
        if (state.block.test(stream.string)) {
          stream.pos = state.block.lastIndex;
          state.block = null;
        } else stream.skipToEnd();
        return 'blockComment';
      }
      if (!stream.eatWhile(/\w/)) stream.next();
      return null;
    },
    indent(state, text, { unit }) {
      const closing = /^[)}\]]/.test(text);
      return Math.max(0, state.depth - Number(closing)) * unit;
    },
    languageData: {
      indentOnInput: /^\s*[)}\]]$/,
      commentTokens: { line: '//', block: { open: '/*', close: '*/' } },
    },
  });
}

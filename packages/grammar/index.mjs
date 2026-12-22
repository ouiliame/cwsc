import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Adapted from hyperweb-io/vscode-cwscript, syntaxes/cwscript.tmLanguage.json.
// Same scopes, with current lexer keywords, context names, generics and field access.
// https://github.com/hyperweb-io/vscode-cwscript/blob/main/syntaxes/cwscript.tmLanguage.json
const token = (scope, match) => ({ name: scope + '.cwscript', match: match.source });

export const grammar = {
  name: 'cws',
  aliases: ['cwscript'],
  scopeName: 'source.cwscript',
  patterns: [
    { name: 'comment.block.cwscript', begin: '/\\*', end: '\\*/' },
    token('comment.line.double-slash', /\/\/.*/),
    token('string.quoted.single', /'(?:\\.|[^'\\])*'/),
    token('string.quoted.double', /f?"(?:\\.|[^"\\])*"/),
    token('constant.language', /\$[\w]*/),
    token('keyword.special-call', /\b(?:delegate_exec|exec|instantiate|query)!|\bemit\b!?/),
    token('keyword.fail', /\bfail!/),
    token('meta.type.annotation', /@[\w.]+/),
    token('keyword.control', /\b(?:contract|export|impl|interface|exec|reply(?:\.(?:success|error))?|fn|query|and|as|catch|const|else|enum|error|event|extends|for|from|if|implements|import|in|instantiate|is|let|mut|not|or|return|state|struct|try|type|tuple|unit|migrate|send|on|defer)\b/),
    token('constant.language', /\b(?:None|true|false)\b/),
    token('constant.numeric', /\b\d[\d_]*(?:\.\d+)?\b/),
    token('entity.name.function', /#\w+|\b[a-z_]\w*!?(?=\s*\()/),
    token('entity.name.type', /%\w+|\b[A-Z]\w*!?/),
    token('variable.other.property', /(?<=\.)\w+|\b\w+(?=\s*:)/),
    token('keyword.operator', /[?~!=+*/%^|&<>-]+/),
    token('punctuation', /[;:()\x5b\]{},.]/),
  ],
};

const tokens = readFileSync(createRequire(import.meta.url).resolve('@cwscript/brand/tokens.css'), 'utf8');
function theme(mode) {
  const block = tokens.split('[data-theme="' + mode + '"]')[1].split('}')[0];
  const palette = Object.fromEntries(
    Array.from(block.matchAll(/--cws-([a-z-]+):\s*(#[0-9a-f]+);/gi), ([, key, value]) => [key, value]),
  );
  const rule = (scope, key, fontStyle = '') => ({
    scope, settings: { foreground: palette[key], fontStyle },
  });
  return {
    name: 'cwscript-' + mode,
    type: mode,
    colors: {
      'editor.background': palette.code, 'editor.foreground': palette.text,
    },
    tokenColors: [
      rule('keyword, storage', 'keyword'),
      rule('keyword.operator', 'operator'),
      rule('keyword.fail', 'fail', 'bold'),
      rule('keyword.special-call', 'special-call', 'bold'),
      rule('variable.other.property, variable.other.member', 'property'),
      rule('constant, variable.language', 'constant'),
      rule('entity.name.type, support.type, storage.type.numeric', 'type'),
      rule('string', 'string'),
      rule('entity.name.function, support.function, meta.type.annotation', 'function', 'italic'),
      rule('comment', 'comment', 'italic'),
      rule('punctuation', 'punctuation'),
    ],
  };
}

export const themes = { dark: theme('dark'), light: theme('light') };

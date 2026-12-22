import { basename } from 'node:path';
import * as A from '../compiler/src/ast';
import { CWScriptLexer as L } from '../compiler/src/grammar/CWScriptLexer';
import type { CWScriptParseResult as Unit } from '../compiler/src/parser';
import { compose, memberKey } from '../compiler/src/semantics/composition';
import { CharStreams } from 'antlr4ts';

export type Entry = {
  name: string;
  signature: string;
  description: string;
  fields: { name: string; description: string }[];
  inherited?: string;
};

export interface Reference {
  name: string;
  description: string;
  entries: Entry[];
  api: string[];
}

function comment(node: A.AstNode) {
  // The AST drops parameter docs, but their token remains part of ParamContext.
  const token = node.nearestNodeCtx.start;
  if (token.type === L.DOC_LINE_COMMENT)
    return token.text!.replace(/^\/\/\/ ?/gm, '').trim();
  if (token.type === L.DOC_BLOCK_COMMENT)
    return token
      .text!.slice(3, -2)
      .replace(/^\s*\* ?/gm, '')
      .trim();
  return '';
}

function signature(source: string[], node: A.Stmt) {
  const ctx = node.nearestNodeCtx;
  // A body-less interface handler gives its synthetic block the handler's own context.
  const body =
    'body' in node && node.body.$antlrParseRuleCtx !== ctx ? node.body.$indices : null;
  const end = body?.start ?? (ctx.stop ?? ctx.start).stopIndex + 1;
  const raw = source.slice(ctx.start.startIndex, end).join('');
  const tokens = new L(CharStreams.fromString(raw)).getAllTokens();
  const comments = new Set<number>([
    L.LINE_COMMENT,
    L.BLOCK_COMMENT,
    L.DOC_LINE_COMMENT,
    L.DOC_BLOCK_COMMENT,
  ]);
  return tokens
    .map((t) => {
      if (t.type === L.DOC_LINE_COMMENT) return '\n';
      return comments.has(t.type) ? ' ' : t.text;
    })
    .join('')
    .replace(/^[ \t]*\r?\n/gm, '')
    .trim()
    .replace(/;$/, '')
    .trimEnd();
}

export function reference(unit: Unit): Reference {
  const sources = new Map<A.SourceFile, string[]>();
  function index(file: Unit) {
    if (sources.has(file.ast)) return;
    const error = file.diagnostics.find((d) => d.severity === 1);
    if (error)
      throw Error(
        basename(file.file) + ':' + (error.range.start.line + 1) + ': ' + error.message
      );
    // ANTLR spans count code points. JS string.slice counts UTF-16 units.
    sources.set(file.ast, Array.from(file.sourceText.text));
    for (const dep of file.imports.values()) index(dep);
  }
  index(unit);
  const { contract } = compose(unit, unit.imports, (msg) => {
    throw Error(msg);
  });
  const entries: Entry[] = [],
    api: string[] = [];
  const documentedBlocks = new Set<A.StateBlockDefn>();
  function add(node: A.Stmt, prefix = '') {
    if (node.$kind === 'StateBlockDefn') {
      // Composition merges the state fields and gives them a synthetic
      // block. The original block still owns each field's documentation.
      for (const field of node.stateFields.toArray()) {
        const block = field.nearestAncestorOfType(A.StateBlockDefn);
        if (block && block.doc && !documentedBlocks.has(block)) {
          documentedBlocks.add(block);
          entries.push({
            name: prefix + 'Storage',
            signature: '',
            description: comment(block),
            fields: [],
          });
        }
        add(field, prefix);
      }
      return;
    }
    const label =
      memberKey(node) ??
      (node.$kind === 'InterfaceDefn' ? 'interface ' + node.name.value : null);
    if (!label) return;
    const file = node.nearestAncestorOfType(A.SourceFile)!;
    const owner = node.nearestAncestorOfType(A.ContractDefn)?.name.value;
    const fields: Entry['fields'] = [];
    const document = (item: A.AstNode & { name: A.Ident }) => {
      const description = comment(item);
      if (description) fields.push({ name: item.name.value, description });
    };
    if ('params' in node) node.params.forEach(document);
    if ('fields' in node && node.$kind !== 'ExportStmt') node.fields.forEach(document);
    if (node.$kind === 'EnumDefn') node.variants.forEach(document);
    const entry: Entry = {
      name: prefix + label,
      description: comment(node),
      signature: signature(sources.get(file)!, node),
      fields,
    };
    if (owner && owner !== contract?.name.value) entry.inherited = owner;
    if (
      owner &&
      ['InstantiateDefn', 'ExecDefn', 'QueryDefn', 'FnDefn'].includes(node.$kind)
    )
      api.push(entry.signature);
    entries.push(entry);
    if (node.$kind === 'InterfaceDefn')
      node.body.stmts.forEach((s) => add(s, node.name.value + '.'));
  }
  unit.ast.stmts.forEach((node) => add(node));
  contract?.body.stmts.forEach((node) => add(node));
  return {
    name: contract?.name.value ?? basename(unit.file, '.cws'),
    description: contract ? comment(contract) : '',
    entries,
    api,
  };
}

// Treat comments as text. Registry submissions must not inject raw HTML,
// MDX expressions, links or code fences into a consumer's documentation.
function plain(text: string) {
  return text
    .replace(/[&<>{}\\`*[\]!|~]/g, (c) => '&#' + c.charCodeAt(0) + ';')
    .replace(
      /^(import|export)\b/gm,
      (word) => '&#' + word.charCodeAt(0) + ';' + word.slice(1)
    );
}
function fenced(code: string) {
  // A declaration starts at its first token, but subsequent lines include
  // the enclosing contract's indentation. Dedent just those lines for display.
  const [head, ...rest] = code.split(/\r?\n/);
  const margin = Math.min(
    ...rest.filter((s) => s.trim()).map((s) => s.length - s.trimStart().length)
  );
  code = [head, ...rest.map((s) => s.slice(margin))].join('\n');
  const fence = '`'.repeat(
    Math.max(3, ...Array.from(code.matchAll(/`+/g), (m) => m[0].length + 1))
  );
  return fence + 'cws\n' + code + '\n' + fence;
}

export function markdown(page: Reference) {
  const parts = [
    '# ' + plain(page.name),
    'CWScript · cosmwasm-std 1.5',
    plain(page.description),
  ];
  for (const entry of page.entries) {
    parts.push('## ' + plain(entry.name), plain(entry.description));
    if (entry.inherited) parts.push('Inherited from ' + plain(entry.inherited) + '.');
    if (entry.signature) parts.push(fenced(entry.signature));
    if (entry.fields.length)
      parts.push(
        entry.fields
          .map((f) => '- **' + plain(f.name) + '** ' + plain(f.description))
          .join('\n')
      );
  }
  return parts.filter(Boolean).join('\n\n') + '\n';
}

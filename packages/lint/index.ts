import * as A from '../compiler/src/ast';
import { CWScriptParser } from '../compiler/src/parser/CWScriptParser';
import type { Issue } from '../compiler/src/browser-api';

export const rules = {
  'unchecked-address':
    'Addr.unchecked skips address validation. Use Addr.validate! for an address from a caller.',
  'discarded-comparison':
    'This comparison discards its result. A guard needs a branch that rejects the call.',
  'zero-divisor':
    'The divisor is always zero. Check the divisor before dividing or taking a remainder.',
  'unbounded-scan':
    'This storage scan has no page limit. Supply a bounded limit to cap the number of rows read.',
};
export type Rule = keyof typeof rules;
export type Finding = Issue & { code?: Rule };

function unwrap(expr: A.Expr): A.Expr {
  return expr.$kind === 'GroupedExpr' ? unwrap(expr.expr) : expr;
}

function zero(value: A.Expr) {
  const v = unwrap(value);
  return (v.$kind === 'IntLit' || v.$kind === 'DecLit') && /^[0_.]+$/.test(v.value);
}

function unbounded(call: A.CallExpr) {
  if (
    call.fn.$kind !== 'DotExpr' ||
    !['range', 'keys', 'values'].includes(call.fn.memberName.value)
  )
    return false;
  let map = call.fn.obj;
  if (
    map.$kind === 'CallExpr' &&
    map.fn.$kind === 'DotExpr' &&
    map.fn.memberName.value === 'prefix'
  )
    map = map.fn.obj;
  if (
    map.$kind !== 'DotExpr' ||
    map.obj.$kind !== 'IdentExpr' ||
    map.obj.ident.value !== '$state'
  )
    return false;
  const limit = call.args.find((arg, i) =>
    arg.name ? arg.name.value === 'limit' : i === 1
  );
  return !limit || unwrap(limit.value).$kind === 'NoneLit';
}

// Walk the current buffer only. Imported declarations get their own diagnostics.
export function lintAst(ast: A.SourceFile): Finding[] {
  const issues: Finding[] = [];
  function warn(node: A.AstNode, code: Rule) {
    const token = node.nearestNodeCtx.start;
    issues.push({
      code,
      severity: 'warning',
      line: token.line,
      column: token.charPositionInLine + 1,
      message: rules[code],
    });
  }
  for (const node of ast.walkDescendants()) {
    if (node instanceof A.CallExpr && node.fn.$kind === 'DotExpr') {
      if (
        node.fn.obj.$kind === 'IdentExpr' &&
        node.fn.obj.ident.value === 'Addr' &&
        node.fn.memberName.value === 'unchecked'
      )
        warn(node, 'unchecked-address');
      if (unbounded(node)) warn(node.fn.memberName, 'unbounded-scan');
    }
    if (node instanceof A.ExprStmt && node.semi && node.$parent?.$kind === 'List') {
      const value = unwrap(node.value);
      if (
        value.$kind === 'BinOpExpr' &&
        ['==', '!=', '<', '>', '<=', '>='].includes(value.op)
      )
        warn(value, 'discarded-comparison');
    }
    if (node instanceof A.BinOpExpr && ['/', '%'].includes(node.op) && zero(node.rhs))
      warn(node.rhs, 'zero-divisor');
    if (
      (node instanceof A.AssignStmt ||
        node instanceof A.MemberAssignStmt ||
        node instanceof A.IndexAssignStmt) &&
      ['/=', '%='].includes(node.assignOp) &&
      zero(node.value)
    )
      warn(node.value, 'zero-divisor');
  }
  return issues.sort((a, b) => a.line - b.line || a.column - b.column);
}

export function lint(text: string): Finding[] {
  const unit = CWScriptParser.parse(text);
  if (unit.diagnostics.length)
    return unit.diagnostics.map((d) => ({
      severity: 'error',
      line: d.range.start.line + 1,
      column: d.range.start.character + 1,
      message: typeof d.message === 'string' ? d.message : d.message.value,
    }));
  return lintAst(unit.ast);
}

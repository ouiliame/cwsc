import * as Ast from '../ast';
import { isHandler, memberKey } from './composition';
import type { Diagnostic } from 'vscode-languageserver-types';

function isState(expr: Ast.Expr): boolean {
  while (expr instanceof Ast.DotExpr || expr instanceof Ast.IndexExpr)
    expr = expr.obj;
  return expr instanceof Ast.IdentExpr && expr.ident.value === '$state';
}

export class StaticAnalysisVisitor extends Ast.AstValidatorVisitor {
  public SOURCE = 'cwscript/semantics/static-analysis';

  visitSourceFile(node: Ast.SourceFile): Diagnostic[] {
    const errors = this.defaultVisit(node);
    for (const stmt of node.stmts.toArray()) {
      if (
        !stmt.$kind.endsWith('Defn') &&
        !stmt.$kind.startsWith('Const') &&
        !(stmt instanceof Ast.ImportStmt || stmt instanceof Ast.ExportStmt)
      ) {
        errors.push(
          this.makeError(
            stmt,
            'Expected a top-level declaration. Put executable statements inside a handler or function.'
          )
        );
      }
    }
    return errors;
  }

  visitInterfaceDefn(node: Ast.InterfaceDefn): Diagnostic[] {
    const errors = this.defaultVisit(node);
    const keys = new Set<string>();
    for (const s of node.body.stmts.toArray()) {
      if (!isHandler(s)) {
        if (!(
          s instanceof Ast.StructDefn ||
          s instanceof Ast.EnumDefn ||
          s instanceof Ast.TupleDefn ||
          s instanceof Ast.UnitDefn ||
          s instanceof Ast.TypeAliasDefn ||
          s instanceof Ast.ErrorDefn ||
          s instanceof Ast.EventDefn
        ))
          errors.push(
            this.makeError(
              s,
              'Interfaces declare message signatures and types only'
            )
          );
        continue;
      }
      if (s.body.stmts.length)
        errors.push(
          this.makeError(
            s.body,
            'Interface handlers cannot have implementations. Move the body to a contract that implements the interface.'
          )
        );
      const key = memberKey(s)!;
      if (keys.has(key))
        errors.push(this.makeError(s, 'Duplicate interface handler ' + key));
      keys.add(key);
    }
    return errors;
  }

  visitContractDefn(node: Ast.ContractDefn): Diagnostic[] {
    const errors = this.defaultVisit(node);
    const declared = new Set<string>();
    for (const stmt of node.body.stmts.toArray()) {
      if (!stmt.$kind.endsWith('Defn') && !stmt.$kind.startsWith('Const')) {
        errors.push(
          this.makeError(
            stmt,
            'Expected a declaration inside the contract. Put executable statements inside a handler such as exec #run() {}.'
          )
        );
      }
      // The builder synthesizes a block with the handler context for a
      // body-less signature. An explicit {} has its own block context.
      if (
        isHandler(stmt) &&
        stmt.body.$antlrParseRuleCtx === stmt.$antlrParseRuleCtx
      )
        errors.push(
          this.makeError(
            stmt,
            'Contract handlers require a body. Add { ... } after the signature or declare it in an interface.'
          )
        );
      const entries =
        stmt instanceof Ast.StateBlockDefn
          ? stmt.stateFields.toArray()
          : [stmt];
      for (const def of entries) {
        const key = memberKey(def);
        if (!key) continue;
        const token =
          'name' in def && def.name instanceof Ast.Ident ? def.name : def;
        if (declared.has(key))
          errors.push(
            this.makeError(
              token,
              `Duplicate ${key}. Rename one declaration or remove the duplicate.`
            )
          );
        declared.add(key);
      }
    }
    errors.push(...this.checkStateTypes(node));
    return errors;
  }

  checkStateTypes(
    node: Ast.ContractDefn,
    origin?: Ast.SourceFile
  ): Diagnostic[] {
    const errors: Diagnostic[] = [];
    const items = new Map(
      node
        .descendantsOfType(Ast.StateItemDefn)
        .map((field) => [field.name.value, field.ty])
    );
    for (const query of node.descendantsOfType(Ast.QueryDefn)) {
      if (origin && query.nearestAncestorOfType(Ast.SourceFile) !== origin)
        continue;
      if (!(query.returnTy instanceof Ast.IdentTypeExpr)) continue;
      const expected = query.returnTy.ident.value;
      for (const ret of query.body.descendantsOfType(Ast.ReturnStmt)) {
        if (ret.nearestAncestorOfType(Ast.ClosureExpr)) continue;
        // Follow simple aliases within the return's block. Stop at the
        // nearest binding, including shadowing and destructuring.
        let value = ret.value;
        const block = ret.nearestAncestorOfType(Ast.Block);
        const statements = block?.stmts.toArray() ?? [];
        for (
          let i = statements.indexOf(ret) - 1;
          i >= 0 && value instanceof Ast.IdentExpr;
          i--
        ) {
          const stmt = statements[i];
          const name = value.ident.value;
          if (stmt instanceof Ast.LetIdentStmt && stmt.name.value === name) {
            if (stmt.ty) break;
            value = stmt.value;
          } else if (
            stmt instanceof Ast.LetTupleStmt &&
            stmt.names.find((n) => n.value === name)
          )
            break;
          else if (
            stmt instanceof Ast.LetStructStmt &&
            stmt.bindings.find((b) => (b.alias ?? b.name).value === name)
          )
            break;
          else if (stmt instanceof Ast.AssignStmt && stmt.name.value === name)
            break;
        }
        if (!(
          value instanceof Ast.DotExpr &&
          value.obj instanceof Ast.IdentExpr &&
          value.obj.ident.value === '$state'
        ))
          continue;
        const ty = items.get(value.memberName.value);
        if (!(ty instanceof Ast.IdentTypeExpr)) continue;
        const actual = ty.ident.value;
        const primitive =
          /^(U(8|16|32|64|128|256)|Int|String|Bool|Dec|Binary)$/;
        if (
          primitive.test(expected) &&
          primitive.test(actual) &&
          actual !== expected &&
          !(expected === 'U128' && /^(U(8|16|32|64)|Int)$/.test(actual))
        ) {
          errors.push(
            this.makeError(
              ret.value,
              `Query returns ${actual} but declares ${expected}. Change the result to -> ${actual} or return a ${expected} value.`
            )
          );
        }
      }
    }
    for (const assign of node.descendantsOfType(Ast.MemberAssignStmt)) {
      if (origin && assign.nearestAncestorOfType(Ast.SourceFile) !== origin)
        continue;
      if (!(
        assign.obj instanceof Ast.IdentExpr &&
        assign.obj.ident.value === '$state'
      ))
        continue;
      const ty = items.get(assign.memberName.value);
      if (ty) errors.push(...this.checkLiteral(ty, assign.value));
    }
    return errors;
  }

  // Only diagnose direct, provable literal mismatches. Rust still checks
  // expressions involving generics, aliases and inferred local types.
  private checkLiteral(ty: Ast.TypeExpr, value: Ast.Expr): Diagnostic[] {
    if (ty instanceof Ast.OptionTypeExpr) {
      return value instanceof Ast.NoneLit
        ? []
        : this.checkLiteral(ty.ty, value);
    }
    if (!(ty instanceof Ast.IdentTypeExpr)) return [];
    const expected = ty.ident.value;
    const integer = /^(U(8|16|32|64|128|256)|Int)$/.test(expected);
    if (
      integer &&
      value instanceof Ast.IntLit &&
      /^[0-9_]+$/.test(value.value)
    ) {
      const bits = expected === 'Int' ? 63 : Number(expected.slice(1));
      if (BigInt(value.value.replaceAll('_', '')) >= 1n << BigInt(bits)) {
        return [
          this.makeError(
            value,
            `Integer literal exceeds the range of ${expected}. Use a value at most ${(1n << BigInt(bits)) - 1n} or a wider type.`
          ),
        ];
      }
    }
    const invalid =
      (integer &&
        (value instanceof Ast.StringLit ||
          value instanceof Ast.BoolLit ||
          value instanceof Ast.DecLit)) ||
      (expected === 'Bool' &&
        (value instanceof Ast.StringLit ||
          value instanceof Ast.IntLit ||
          value instanceof Ast.DecLit)) ||
      (value instanceof Ast.NoneLit &&
        (integer || ['Bool', 'String', 'Addr'].includes(expected)));
    if (!invalid) return [];
    const fix =
      value instanceof Ast.NoneLit
        ? `Use an optional type such as ${expected}? to store None.`
        : expected === 'Bool'
          ? 'Use true or false.'
          : 'Use an integer without quotes or a decimal point.';
    return [
      this.makeError(value, `Expected a value of type ${expected}. ${fix}`),
    ];
  }

  visitQueryDefn(node: Ast.QueryDefn): Diagnostic[] {
    const errors: Diagnostic[] = [];
    for (const part of node.body.walkDescendants()) {
      if (
        part instanceof Ast.ReturnStmt &&
        node.returnTy &&
        !part.nearestAncestorOfType(Ast.ClosureExpr)
      ) {
        errors.push(...this.checkLiteral(node.returnTy, part.value));
      }
      if (part instanceof Ast.IdentExpr && part.ident.value === '$res') {
        errors.push(
          this.makeError(
            part,
            'Queries have no response builder ($res). Return the query result with return or use $res in an exec handler.'
          )
        );
      }
      if (part instanceof Ast.IdentExpr && part.ident.value === '$info') {
        errors.push(
          this.makeError(
            part,
            'Queries have no sender or funds ($info). Pass an address as a query parameter or read $info inside an exec handler.'
          )
        );
      }
      if (
        ((part instanceof Ast.MemberAssignStmt ||
          part instanceof Ast.IndexAssignStmt) &&
          isState(part.obj)) ||
        (part instanceof Ast.CallExpr &&
          part.fn instanceof Ast.DotExpr &&
          ['remove', 'update'].includes(part.fn.memberName.value) &&
          isState(part.fn.obj))
      ) {
        errors.push(
          this.makeError(
            part,
            'Queries cannot modify $state. Move this write to an exec handler.'
          )
        );
      }
      if (
        part instanceof Ast.ExecStmt ||
        part instanceof Ast.DelegateExecStmt ||
        part instanceof Ast.InstantiateStmt ||
        part instanceof Ast.SendStmt ||
        part instanceof Ast.EmitStmt
      ) {
        errors.push(
          this.makeError(
            part,
            'Queries cannot send messages or emit events. Use an exec handler for this action.'
          )
        );
      }
    }
    if (
      !errors.length &&
      node.nearestAncestorOfType(Ast.ContractDefn) &&
      !node.body.descendants.some(
        (part) =>
          (part instanceof Ast.ReturnStmt || part instanceof Ast.FailStmt) &&
          !part.nearestAncestorOfType(Ast.ClosureExpr)
      )
    ) {
      errors.push(
        this.makeError(
          node.name,
          'Query must return a value or fail. Write return before the result expression or use fail! on an error path.'
        )
      );
    }
    return errors;
  }
}

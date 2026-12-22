import { bindingError } from './bindings';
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

  visitCallExpr(node: Ast.CallExpr): Diagnostic[] {
    const errors = this.defaultVisit(node);
    const message = bindingError(node);
    if (message) errors.push(this.makeError(node, message));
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
    if (
      node
        .descendantsOfType(Ast.CallExpr)
        .some((c) => c.fn.nearestNodeCtx.text.startsWith('CW2.'))
    ) {
      for (const field of node.descendantsOfType(Ast.StateItemDefn))
        if (field.namespace === 'contract_info')
          errors.push(
            this.makeError(
              field.name,
              'CW2 reserves the contract_info storage key.'
            )
          );
    }
    const namespaces = new Set<string>();
    for (const block of node.descendantsOfType(Ast.StateBlockDefn)) {
      for (const slot of block.stateFields.toArray()) {
        if (
          slot.keyAnnotation &&
          !['key', 'legacy'].includes(slot.keyAnnotation)
        )
          errors.push(
            this.makeError(
              slot.name,
              'Use @key or @legacy to specify a storage key.'
            )
          );
        if (
          slot.storageKey !== undefined &&
          !/^[A-Za-z0-9_.:/-]+$/.test(slot.storageKey)
        )
          errors.push(
            this.makeError(
              slot.name,
              'A storage key must be a nonempty literal without escapes.'
            )
          );
        if (slot.keyAnnotation === 'legacy') {
          for (const ref of node.descendantsOfType(Ast.DotExpr)) {
            if (
              ref.obj.nearestNodeCtx.text !== '$state' ||
              ref.memberName.value !== slot.name.value
            )
              continue;
            let target: Ast.Expr = ref;
            let mutation = false;
            for (const outer of ref.ancestors) {
              if (
                (outer instanceof Ast.MemberAssignStmt ||
                  outer instanceof Ast.IndexAssignStmt) &&
                outer.obj === target
              ) {
                mutation = true;
                break;
              }
              if (
                !(
                  outer instanceof Ast.DotExpr || outer instanceof Ast.IndexExpr
                ) ||
                outer.obj !== target
              )
                break;
              if (
                outer instanceof Ast.DotExpr &&
                outer.$parent instanceof Ast.CallExpr &&
                ['remove', 'update', 'push', 'insert', 'remove_at'].includes(
                  outer.memberName.value
                )
              )
                mutation = true;
              target = outer;
            }
            if (
              ref.nearestAncestorOfType(Ast.MigrateDefn)?.host !== 'migrate' ||
              mutation
            )
              errors.push(
                this.makeError(
                  ref,
                  'A legacy storage view is read-only inside migrate.'
                )
              );
          }
          for (const destructure of node.descendantsOfType(Ast.LetStructStmt))
            if (
              destructure.value.nearestNodeCtx.text === '$state' &&
              destructure.nearestAncestorOfType(Ast.MigrateDefn)?.host !==
                'migrate' &&
              destructure.bindings
                .toArray()
                .some((b) => b.name.value === slot.name.value)
            )
              errors.push(
                this.makeError(
                  destructure,
                  'A legacy storage view is available only inside migrate.'
                )
              );
          for (const stmt of node.descendantsOfType(Ast.MemberAssignStmt))
            if (
              stmt.obj.nearestNodeCtx.text === '$state' &&
              stmt.memberName.value === slot.name.value
            )
              errors.push(
                this.makeError(
                  stmt,
                  'A legacy storage view is read-only inside migrate.'
                )
              );
          continue;
        }
        const key = slot.namespace;
        const names = slot.snapshot
          ? [key, key + '__checkpoints', key + '__changelog']
          : [key];
        for (const name of names) {
          if (namespaces.has(name))
            errors.push(
              this.makeError(
                slot.name,
                'Duplicate writable storage key ' + name
              )
            );
          namespaces.add(name);
        }
      }
    }
    for (const handler of [
      ...node.descendantsOfType(Ast.ExecDefn),
      ...node.descendantsOfType(Ast.QueryDefn),
    ])
      if (handler.isTuple && !handler.params.length)
        errors.push(
          this.makeError(
            handler.params,
            'A tuple message needs a typed parameter.'
          )
        );
    for (const entry of node.descendantsOfType(Ast.MigrateDefn)) {
      if (
        entry.host === 'sudo' &&
        (!entry.transparent ||
          entry.params.length !== 1 ||
          !(entry.params.at(0)?.ty instanceof Ast.IdentTypeExpr) ||
          entry.params.at(0)?.optional)
      )
        errors.push(
          this.makeError(
            entry,
            'A sudo entry point needs one typed message, as in sudo([request: Callback]).'
          )
        );
      if (
        entry.host === 'migrate' &&
        entry.transparent &&
        entry.params.length !== 1
      )
        errors.push(
          this.makeError(
            entry,
            'A transparent migration takes one typed parameter.'
          )
        );
    }
    const replies = node.descendantsOfType(Ast.ReplyDefn);
    for (const reply of replies) {
      if (
        reply.params.length &&
        (reply.params.length !== 1 ||
          reply.params.at(0)?.ty?.nearestNodeCtx.text !== 'U64' ||
          reply.params.at(0)?.optional)
      )
        errors.push(
          this.makeError(reply, 'A routed reply takes one required U64 index.')
        );
    }
    for (const ann of node.descendantsOfType(Ast.Annotation)) {
      const call = ann.value;
      if (
        !(call instanceof Ast.CallExpr) ||
        !(call.fn instanceof Ast.DotExpr) ||
        call.fn.obj.nearestNodeCtx.text !== 'reply'
      )
        continue;
      const name = call.args.at(0)?.value.nearestNodeCtx.text;
      const kind = call.fn.memberName.value.replace(/^on_/, '');
      const def = replies.find(
        (r) => r.name.value === name && r.kind.value === kind
      );
      if (def && call.args.length !== 1 + def.params.length)
        errors.push(
          this.makeError(call, 'Reply arguments must match the declared route.')
        );
      if (
        call.args.length > 1 &&
        (!def || !['success', 'error'].includes(kind))
      )
        errors.push(
          this.makeError(call, 'Expected a declared success or error route.')
        );
    }
    const custom = new Map<string, string>();
    for (const call of node.descendantsOfType(Ast.CallExpr)) {
      const name = call.fn.nearestNodeCtx.text;
      if (name === 'Chain.#send' || name === 'Chain.#query') {
        const type = call.typeArgs.at(0)?.nearestNodeCtx.text;
        if (!type) continue;
        if (custom.has(name) && custom.get(name) !== type)
          errors.push(
            this.makeError(
              call,
              'A contract must use a single custom type for ' + name
            )
          );
        custom.set(name, type);
      }
    }
    for (const exec of node.descendantsOfType(Ast.ExecStmt)) {
      if (!(exec.value instanceof Ast.IdentExpr)) continue;
      const name = exec.value.ident.value;
      const handler = exec.ancestors.find((a) => isHandler(a as Ast.Stmt));
      if (!(
        handler instanceof Ast.ExecDefn ||
        handler instanceof Ast.InstantiateDefn
      ))
        continue;
      const ty = handler.params.find((p) => p.name.value === name)?.ty;
      if (
        ty instanceof Ast.IdentTypeExpr &&
        !['CosmosMsg', 'WasmMsg'].includes(ty.ident.value)
      )
        errors.push(
          this.makeError(
            exec.value,
            'exec! requires a CosmosMsg or WasmMsg value.'
          )
        );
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
          ['remove', 'update', 'push', 'insert', 'remove_at'].includes(
            part.fn.memberName.value
          ) &&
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

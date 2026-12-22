import * as Ast from '../ast';
import type { Diagnostic } from 'vscode-languageserver-types';
import { isSnakeCase, isPascalCase, isCapitalSnake } from '../util/strings';

/** Context-parameter forms mandated by the spec ("Passing Context to
 * Functions"): `$`, `$state` (optionally with a `mut` modifier). */
const CONTEXT_PARAM_NAMES = ['$', '$state'];

/** Valid kinds for reply handler definitions (`reply.<kind> name() {}`). */
const REPLY_KINDS = ['success', 'error'];

export class SyntaxValidatorVisitor extends Ast.AstValidatorVisitor {
  public readonly SOURCE = 'cwscript/parser/syntax-validator';
  // SKIP: SourceFile

  visitImportStmt(node: Ast.ImportStmt): Diagnostic[] {
    const diagnostics = this.defaultVisit(node);

    if (node.bindings.length === 0) {
      diagnostics.push(
        this.makeError(node, 'Import statement must import at least one item')
      );
    }
    return diagnostics;
  }

  visitLetIdentStmt(node: Ast.LetIdentStmt): Diagnostic[] {
    const diagnostics = this.defaultVisit(node);
    // check that variables use snake_case
    if (node.name.value[0] === '#') {
      diagnostics.push(
        this.makeWarning(node.name, 'Variable names should not start with a #')
      );
    }

    if (!isSnakeCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node, 'Variable names should be snake_case')
      );
    }
    return diagnostics;
  }

  visitLetTupleStmt(node: Ast.LetTupleStmt): Diagnostic[] {
    const diagnostics = this.defaultVisit(node);
    if (!node.names || node.names.length === 0) {
      diagnostics.push(
        this.makeError(node, 'Tuple binding must have at least one name')
      );
    }
    node.names.forEach((name) => {
      if (!isSnakeCase(name.value)) {
        diagnostics.push(
          this.makeWarning(name, 'Variable names should be snake_case')
        );
      }
    });
    return diagnostics;
  }

  visitLetStructStmt(node: Ast.LetStructStmt): Diagnostic[] {
    const diagnostics = this.defaultVisit(node);
    if (node.bindings.length === 0) {
      diagnostics.push(
        this.makeError(node, 'Struct binding must have at least one name')
      );
    }
    node.bindings.forEach((binding) => {
      if (binding.alias && !isSnakeCase(binding.alias.value)) {
        diagnostics.push(
          this.makeWarning(binding.alias, 'Variable names should be snake_case')
        );
      }
    });
    return diagnostics;
  }

  visitConstIdentStmt(node: Ast.ConstIdentStmt): Diagnostic[] {
    const diagnostics = this.defaultVisit(node);
    if (!isCapitalSnake(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Constant names should be CAPITAL_SNAKE')
      );
    }
    return diagnostics;
  }

  // SKIP: AssignStmt
  // SKIP: MemberAssignStmt
  // SKIP: IndexAssignStmt
  // SKIP: ReturnStmt
  // SKIP: ExecStmt
  // SKIP: InstantiateStmt
  // SKIP: EmitStmt

  visitContractDefn(node: Ast.ContractDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (!isPascalCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Contract names should be PascalCase')
      );
    }
    return diagnostics;
  }

  visitInterfaceDefn(node: Ast.InterfaceDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (!isPascalCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Interface names should be PascalCase')
      );
    }
    return diagnostics;
  }

  visitStructDefn(node: Ast.StructDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    // Anonymous inline structs (`-> struct { balance: Int }`) have no name.
    if (node.name && !isPascalCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Struct names should be PascalCase')
      );
    }
    return diagnostics;
  }

  visitTupleDefn(node: Ast.TupleDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (!isPascalCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Tuple names should be PascalCase')
      );
    }
    return diagnostics;
  }

  visitUnitDefn(node: Ast.UnitDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (!isPascalCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Unit names should be PascalCase')
      );
    }
    return diagnostics;
  }

  visitEnumDefn(node: Ast.EnumDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (!isPascalCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Enum names should be PascalCase')
      );
    }
    if (!node.variants || node.variants.length === 0) {
      diagnostics.push(
        this.makeError(node, 'Enum definition must have at least one variant')
      );
    }
    return diagnostics;
  }

  visitEnumVariantStructDefn(node: Ast.EnumVariantStructDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);

    if (node.name.value[0] !== '#') {
      diagnostics.push(
        this.makeError(
          node.name,
          `Enum variant names must start with #. Write #${node.name.value}.`
        )
      );
    }
    if (!isPascalCase(node.name.value.substring(1))) {
      diagnostics.push(
        this.makeWarning(node.name, 'Enum variant names should be PascalCase')
      );
    }
    return diagnostics;
  }

  visitEnumVariantTupleDefn(node: Ast.EnumVariantTupleDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);

    if (!node.name.isHashIdent) {
      diagnostics.push(
        this.makeError(
          node.name,
          `Enum variant names must start with #. Write #${node.name.value}.`
        )
      );
    }

    if (!isPascalCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Enum variant names should be PascalCase')
      );
    }
    return diagnostics;
  }

  visitEnumVariantUnitDefn(node: Ast.EnumVariantUnitDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);

    if (!node.name.isHashIdent) {
      diagnostics.push(
        this.makeError(
          node.name,
          `Enum variant names must start with #. Write #${node.name.value}.`
        )
      );
    }

    if (!isPascalCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Enum variant names should be PascalCase')
      );
    }
    return diagnostics;
  }

  visitTypeAliasDefn(node: Ast.TypeAliasDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (node.name.isHashIdent) {
      diagnostics.push(
        this.makeError(node.name, 'Type alias names cannot start with #')
      );
    }
    if (node.name.isDollarIdent) {
      diagnostics.push(
        this.makeError(node.name, 'Type alias names cannot start with $')
      );
    }

    if (!isPascalCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Type alias names should be PascalCase')
      );
    }
    return diagnostics;
  }

  visitFnDefn(node: Ast.FnDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (node.name.isHashIdent) {
      diagnostics.push(
        this.makeError(node.name, 'Function names cannot start with #')
      );
    }
    if (node.name.isDollarIdent) {
      diagnostics.push(
        this.makeError(node.name, 'Function names cannot start with $')
      );
    }
    if (
      !isSnakeCase(node.name.value) &&
      !/^__[a-z]+__$/.test(node.name.value)
    ) {
      diagnostics.push(
        this.makeWarning(node.name, 'Function names should be snake_case')
      );
    }
    return diagnostics;
  }

  visitInstantiateDefn(node: Ast.InstantiateDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (node.returnTy) {
      diagnostics.push(
        this.makeHint(node, '#instantiate return type can be omitted')
      );
    }
    return diagnostics;
  }

  visitExecDefn(node: Ast.ExecDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (node.returnTy) {
      diagnostics.push(
        this.makeHint(node, 'exec #fn return type can be omitted')
      );
    }
    if (!node.name.isHashIdent) {
      diagnostics.push(
        this.makeError(
          node.name,
          `Exec names must start with #. Write exec #${node.name.value}(...).`
        )
      );
    }
    if (!isSnakeCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Exec names should be snake_case')
      );
    }
    return diagnostics;
  }

  visitQueryDefn(node: Ast.QueryDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (!node.name.isHashIdent) {
      diagnostics.push(
        this.makeError(
          node.name,
          `Query names must start with #. Write query #${node.name.value}(...).`
        )
      );
    }
    if (!isSnakeCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Query names should be snake_case')
      );
    }
    return diagnostics;
  }

  visitReplyDefn(node: Ast.ReplyDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (!REPLY_KINDS.includes(node.kind.value)) {
      diagnostics.push(
        this.makeError(
          node.kind,
          `Unknown reply kind '${node.kind.value}' (expected 'success' or 'error')`
        )
      );
    }
    if (node.name.isHashIdent || node.name.isDollarIdent) {
      diagnostics.push(
        this.makeError(
          node.name,
          'Reply handler names cannot start with # or $'
        )
      );
    }
    if (!isSnakeCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Reply handler names should be snake_case')
      );
    }
    return diagnostics;
  }

  visitErrorDefn(node: Ast.ErrorDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (node.name.isHashIdent) {
      diagnostics.push(
        this.makeError(node.name, 'Error names cannot start with #')
      );
    }
    if (node.name.isDollarIdent) {
      diagnostics.push(
        this.makeError(node.name, 'Error names cannot start with $')
      );
    }
    if (!isPascalCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Error names should be PascalCase')
      );
    }
    return diagnostics;
  }

  visitEventDefn(node: Ast.EventDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (node.name.isHashIdent) {
      diagnostics.push(
        this.makeError(node.name, 'Event names cannot start with #')
      );
    }
    if (node.name.isDollarIdent) {
      diagnostics.push(
        this.makeError(node.name, 'Event names cannot start with $')
      );
    }
    if (!isPascalCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Event names should be PascalCase')
      );
    }
    return diagnostics;
  }

  visitStateItemDefn(node: Ast.StateItemDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (node.name.isHashIdent) {
      diagnostics.push(
        this.makeError(node.name, 'State item names cannot start with #')
      );
    }
    if (node.name.isDollarIdent) {
      diagnostics.push(
        this.makeError(node.name, 'State item names cannot start with $')
      );
    }
    if (!isSnakeCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'State item names should be snake_case')
      );
    }
    return diagnostics;
  }

  visitStateMapDefn(node: Ast.StateMapDefn): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (node.name.isHashIdent) {
      diagnostics.push(
        this.makeError(node.name, 'State map names cannot start with #')
      );
    }
    if (node.name.isDollarIdent) {
      diagnostics.push(
        this.makeError(node.name, 'State map names cannot start with $')
      );
    }
    if (!isSnakeCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'State map names should be snake_case')
      );
    }
    return diagnostics;
  }

  visitIdentExpr(node: Ast.IdentExpr): Diagnostic[] {
    const name = node.ident.value;
    if (!name.startsWith('$')) return [];
    const fail = (message: string) => [this.makeError(node, message)];
    if (name === '$id') {
      if (!node.ancestors.some(a => a instanceof Ast.ReplyDefn || a instanceof Ast.InlineReply))
        return fail('$id is only available in a reply handler.');
    } else if (['$data', '$events', '$error'].includes(name)) {
      const reply = node.ancestors.find(
        (a) => a instanceof Ast.ReplyDefn || a instanceof Ast.InlineReply
      );
      const expected = name === '$error' ? 'error' : 'success';
      if (reply?.kind.value !== expected && reply?.kind.value !== 'always')
        return fail(
          `${name} is only available in reply.${expected}. Read it inside a reply.${expected} handler.`
        );
    } else if (name === '$info') {
      if (
        node.ancestors.some(
          (a) =>
            a instanceof Ast.MigrateDefn ||
            a instanceof Ast.ReplyDefn ||
            a instanceof Ast.InlineReply
        )
      )
        return fail(
          'This handler has no $info. Save the sender in $state during an exec or #instantiate call.'
        );
      const parent = node.$parent;
      if (
        parent instanceof Ast.DotExpr &&
        !['sender', 'funds'].includes(parent.memberName.value)
      )
        return [
          this.makeError(
            parent.memberName,
            `Unknown field $info.${parent.memberName.value}. Use $info.sender or $info.funds.`
          ),
        ];
    } else if (!['$', '$state', '$env', '$res'].includes(name)) {
      return fail(
        `Unknown context variable ${name}. ` +
          (name === '$sender'
            ? 'Use $info.sender in an exec or #instantiate handler.'
            : 'Use $state for storage or $env for block and contract information.')
      );
    }
    return [];
  }

  public visitCallExpr(node: Ast.CallExpr): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    // argument list - named arguments must come after positional arguments
    if (node.args) {
      const names = new Set<string>();
      let seenNamed = false;
      node.args.forEach((arg) => {
        if (arg.name) {
          if (names.has(arg.name.value))
            diagnostics.push(
              this.makeError(
                arg.name,
                `Duplicate argument ${arg.name.value}. Pass each named argument once.`
              )
            );
          names.add(arg.name.value);
          seenNamed = true;
        } else if (seenNamed) {
          diagnostics.push(
            this.makeError(
              arg,
              'Positional arguments must precede named arguments. Move this value before the first name=value pair or give it a name.'
            )
          );
        }
      });
    }
    return diagnostics;
  }

  // Skip: IndexExpr
  // SKIP: AsExpr
  // SKIP: ExistsExpr
  // SKIP: BinOpExpr
  // SKIP: QueryExpr
  // SKIP: ShortTryExpr
  // SKIP: InExpr
  // SKIP: IsExpr
  // SKIP: EqExpr
  // SKIP: AndExpr
  // SKIP: OrExpr
  // SKIP: IfExpr
  // SKIP: TryCatchElseExpr
  // SKIP: ClosureExpr
  // SKIP: StructExpr
  // SKIP: TupleExpr
  // SKIP: LiteralExpr
  // SKIP: IdentExpr
  // SKIP: GroupedExpr

  // SKIP: GroupedTypeExpr
  // SKIP: ParameterizedTypeExpr
  visitMemberTypeExpr(node: Ast.MemberTypeExpr): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    return diagnostics;
  }
  // SKIP: ArrayTypeExpr
  // SKIP: StructDefnTypeExpr
  // SKIP: TupleDefnTypeExpr
  // SKIP: UnitDefnTypeExpr
  // SKIP: EnumDefnTypeExpr
  visitOptionTypeExpr(node: Ast.OptionTypeExpr): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (node.ty instanceof Ast.OptionTypeExpr) {
      diagnostics.push(this.makeWarning(node, 'Redundant optional type'));
    }
    return diagnostics;
  }
  // SKIP: TypeVarExpr
  // SKIP: IdentTypeExpr

  visitTypeVar(node: Ast.TypeVar): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (!isPascalCase(node.value.replace(/^%/, ''))) {
      diagnostics.push(
        this.makeWarning(node, 'Type variable names should be PascalCase')
      );
    }
    return diagnostics;
  }

  visitList(node: Ast.List<Ast.AstNode>): Diagnostic[] {
    const diagnostics = this.defaultVisit(node);
    const seen = new Set<string>();
    for (const member of node.toArray()) {
      if (!(member instanceof Ast.Param)) continue;
      const name = member.name.value;
      if (seen.has(name))
        diagnostics.push(
          this.makeError(
            member.name,
            `Duplicate parameter ${name}. Rename it or remove the second declaration.`
          )
        );
      seen.add(name);
    }
    return diagnostics;
  }

  visitParam(node: Ast.Param): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    if (node.name.isHashIdent) {
      diagnostics.push(
        this.makeError(node.name, 'Parameter names cannot start with #')
      );
    }
    if (node.name.isDollarIdent) {
      // The spec ("Passing Context to Functions") mandates the context
      // parameter forms `$`, `$state`, and `mut $state`. Only reject
      // arbitrary `$foo` parameter names.
      if (!CONTEXT_PARAM_NAMES.includes(node.name.value)) {
        diagnostics.push(
          this.makeError(
            node.name,
            "Parameter names cannot start with $ (only the context parameters '$' and '$state' are allowed)"
          )
        );
      }
      // Context params are exempt from snake_case / type-annotation checks.
      return diagnostics;
    }
    if (!isSnakeCase(node.name.value)) {
      diagnostics.push(
        this.makeWarning(node.name, 'Parameter names should be snake_case')
      );
    }
    if (
      !node.ty &&
      !node.nearestAncestorOfType(Ast.ClosureExpr) &&
      !node.nearestAncestorOfType(Ast.InlineReply) &&
      node.name.value !== 'self'
    ) {
      const message = `Missing type annotation for ${node.name.value}. Specify a type, for example ${node.name.value}: U32.`;
      const owner = node.$parent?.$parent;
      const handler =
        owner instanceof Ast.ExecDefn ||
        owner instanceof Ast.QueryDefn ||
        owner instanceof Ast.InstantiateDefn ||
        owner instanceof Ast.MigrateDefn;
      diagnostics.push(
        handler
          ? this.makeError(node, message)
          : this.makeWarning(node, message)
      );
    }
    return diagnostics;
  }

  visitParamList(node: Ast.List<Ast.Param>): Diagnostic[] {
    let diagnostics = this.defaultVisit(node);
    // make sure all optional parameters are at the end
    let seenOptional = false;
    node.forEach((param) => {
      if (param.optional) {
        seenOptional = true;
      } else if (seenOptional) {
        diagnostics.push(
          this.makeError(param, 'Optional parameters must follow required ones')
        );
      }
    });
    // warn about double optional parameters
    node.forEach((param) => {
      if (param.optional && param.ty instanceof Ast.OptionTypeExpr) {
        diagnostics.push(
          this.makeWarning(param, 'Redundant optional parameter')
        );
      }
    });
    return diagnostics;
  }
}

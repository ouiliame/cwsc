import { typeImports } from './semantics/type-imports';
import { incompleteOutput } from './semantics/unsupported';
import { compose } from './semantics/composition';
import type { Diagnostic } from 'vscode-languageserver-types';
import * as Ast from './ast';
import { CWScriptParser, CWScriptParseResult } from './parser';
import { StaticAnalysisVisitor } from './semantics/static-analysis-visitor';
import {
  contractAstToCg,
  synthesizeAnonStructNames,
} from './e2e-helpers/contract-to-cg';
import { firstPlaceholder } from './e2e-helpers/block-to-cg';
import { formatRust } from './rust/format';

import type { Compilation, Issue } from './browser-api';
export type { Compilation, Issue } from './browser-api';

function issue(d: Diagnostic): Issue {
  const severity = ['error', 'error', 'warning', 'info', 'hint'] as const;
  return {
    severity: severity[d.severity ?? 1],
    message: typeof d.message === 'string' ? d.message : d.message.value,
    line: (d.range?.start.line ?? 0) + 1,
    column: (d.range?.start.character ?? 0) + 1,
  };
}

export function parse(text: string, file: string): CWScriptParseResult {
  const result = CWScriptParser.parse(text, file);
  const analysis = new StaticAnalysisVisitor(text, file);
  result.diagnostics.push(...analysis.visit(result.ast));
  return result;
}

export function compileFile(
  target: CWScriptParseResult,
  sources: Map<string, CWScriptParseResult> = target.imports,
  options: { library?: boolean; allowPlaceholders?: boolean } = {}
): Compilation & { name?: string } {
  const diagnostics = target.diagnostics.map(issue);
  const files: Record<string, string> = {};
  if (
    !target.ast.stmts.length &&
    diagnostics.some((d) => d.severity === 'error')
  )
    return { files, diagnostics };
  const origins = new Map<Ast.SourceFile, CWScriptParseResult>();
  function report(
    severity: Issue['severity'],
    message: string,
    node: Ast.AstNode
  ) {
    const start = node.nearestNodeCtx.start;
    const owner = node.nearestAncestorOfType(Ast.SourceFile);
    const src = owner && owner !== target.ast && origins.get(owner);
    diagnostics.push({
      ...(src ? { file: src.file } : {}),
      severity,
      message,
      line: start.line,
      column: start.charPositionInLine + 1,
    });
  }
  const partial = options.allowPlaceholders ? 'warning' : 'error';
  function link(
    unit: CWScriptParseResult,
    bindings: Map<string, CWScriptParseResult>
  ) {
    if (origins.has(unit.ast)) return;
    origins.set(unit.ast, unit);
    for (const imp of unit.ast.descendantsOfType(Ast.ImportStmt)) {
      const path = imp.src.value.slice(1, -1);
      const lib = bindings.get(path);
      if (!lib && (!path.startsWith('.') || !path.endsWith('.cws'))) continue;
      if (!lib)
        report(
          partial,
          `Cannot resolve local import ${path}. Check the .cws path relative to this file. In the browser, put both declarations in one source.`,
          imp.src
        );
      else if (lib.diagnostics.some((d) => d.severity === 1)) {
        for (const d of lib.diagnostics.filter((d) => d.severity === 1))
          diagnostics.push({ ...issue(d), file: lib.file });
      } else {
        if (path.startsWith('.')) {
          for (const binding of imp.bindings.toArray()) {
            const name = binding.name.value;
            if (
              !lib.ast.stmts.find((s) => 'name' in s && s.name?.value === name)
            )
              report(
                'error',
                `No declaration named ${name} in ${path}. Check the imported name or declare it in that file.`,
                binding.name
              );
          }
        }
        link(lib, lib.imports);
      }
    }
  }
  link(target, sources);
  try {
    const composition = compose(target, sources, (message, node) =>
      report('error', message, node)
    );
    const { contract } = composition;
    if (diagnostics.some((d) => d.severity === 'error'))
      return { files, diagnostics };
    if (!contract) {
      if (!options.library || !target.ast.stmts.length)
        diagnostics.push({
          severity: 'error',
          message:
            'Expected a contract definition. Add a contract such as contract Counter { #instantiate() {} }.',
          line: 1,
          column: 1,
        });
      return { files, diagnostics };
    }
    if (contract.base) {
      // Recheck assignments and return values with inherited fields in scope.
      const owners = new Set(
        contract.body.stmts.map((s) => s.nearestAncestorOfType(Ast.SourceFile))
      );
      for (const owner of owners) {
        if (!owner) continue;
        const src = origins.get(owner)!;
        const analysis = new StaticAnalysisVisitor(src.sourceText, src.file);
        for (const d of analysis.checkStateTypes(contract, owner))
          diagnostics.push(
            src === target ? issue(d) : { ...issue(d), file: src.file }
          );
      }
      if (diagnostics.some((d) => d.severity === 'error'))
        return { files, diagnostics };
    }
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(contract.name.value)) {
      report(
        'error',
        'Expected a contract name starting with a letter',
        contract.name
      );
      return { files, diagnostics };
    }
    if (!contract.descendantsOfType(Ast.InstantiateDefn).length) {
      report(
        'warning',
        'No #instantiate handler. Generated an empty InstantiateMsg.',
        contract
      );
    }
    let reported = false;
    const crate = generate(
      contract,
      target,
      sources,
      origins,
      composition,
      (node, reason) => {
        if (reported) return;
        reported = true;
        report(partial, incompleteOutput(reason), node);
      }
    );
    const raw = crate.getFile('src/lib.rs');
    const fallback = !reported && firstPlaceholder(raw);
    if (fallback) report(partial, incompleteOutput(fallback), contract);
    if (diagnostics.some((d) => d.severity === 'error'))
      return { files, diagnostics };
    const rust = formatRust(raw);
    return {
      name: crate.config.package.name,
      files: {
        'Cargo.toml': crate.cargoToml(),
        ...crate.files,
        'src/lib.rs': rust,
      },
      diagnostics,
    };
  } catch (error) {
    diagnostics.push({
      severity: 'error',
      message: error instanceof Error ? error.message : String(error),
      line: 1,
      column: 1,
    });
    return { files, diagnostics };
  }
}

function generate(
  contract: Ast.ContractDefn,
  target: CWScriptParseResult,
  sources: Map<string, CWScriptParseResult>,
  origins: Map<Ast.SourceFile, CWScriptParseResult>,
  composition: ReturnType<typeof compose>,
  onPlaceholder: (node: Ast.AstNode, reason: string) => void
) {
  // Collect top-level (module-scope) struct/enum/const definitions.
  // Start with the target file's own definitions, then resolve `import { X }`
  // bindings against the other source files in the project (by name), so
  // locally-imported .cws types generate as real types instead of stubs.
  const isTopLevel = (n: Ast.AstNode) =>
    !n.nearestAncestorOfType(Ast.ContractDefn) &&
    !n.nearestAncestorOfType(Ast.InterfaceDefn);

  let topLevelStructs: Ast.StructDefn[] = [];
  let topLevelEnums: Ast.EnumDefn[] = [];
  const topLevelConsts = contract.body.stmts
    .toArray()
    .filter((s): s is Ast.ConstIdentStmt => s instanceof Ast.ConstIdentStmt);
  let topLevelTuples: Ast.TupleDefn[] = [];
  let topLevelUnits: Ast.UnitDefn[] = [];
  let topLevelImpls: Ast.ImplDefn[] = [];
  let topLevelAliases: Ast.TypeAliasDefn[] = [];
  let topLevelErrors: Ast.ErrorDefn[] = [];
  let topLevelEvents: Ast.EventDefn[] = [];
  const seenNames = new Set(topLevelConsts.map((c) => 'const:' + c.name.value));
  const imports = typeImports(
    target,
    sources,
    origins,
    contract,
    onPlaceholder
  );
  const local = [target, new Map<string, string>()] as const;
  for (const [pr, importedNames] of [local, ...imports]) {
    // give anonymous inline structs deterministic names before extraction
    synthesizeAnonStructNames(pr.ast);
    const fromTarget = pr === target;
    // From other files, only pull in definitions the target file imports;
    // rename to the local alias when `import { X as Y }` was used.
    const localNames = (defnName: string): string[] => {
      if (fromTarget) return [defnName];
      return [...importedNames]
        .filter(([, src]) => src === defnName)
        .map(([name]) => name);
    };
    const collect = <T extends { name: Ast.Ident | null }>(
      nodes: T[],
      out: T[],
      keyPrefix = ''
    ) => {
      for (const node of nodes) {
        const orig = node.name?.value;
        if (!orig) continue;
        for (const n of localNames(orig)) {
          if (seenNames.has(keyPrefix + n)) continue;
          seenNames.add(keyPrefix + n);
          // Keep the library AST intact for other importers.
          out.push(
            orig === n
              ? node
              : Object.assign(
                  Object.create(Object.getPrototypeOf(node)),
                  node,
                  { name: new Ast.Ident(n) }
                )
          );
        }
      }
    };
    collect(
      pr.ast.descendantsOfType(Ast.StructDefn).filter(isTopLevel),
      topLevelStructs
    );
    collect(
      pr.ast.descendantsOfType(Ast.EnumDefn).filter(isTopLevel),
      topLevelEnums
    );
    collect(
      pr.ast.descendantsOfType(Ast.TupleDefn).filter(isTopLevel),
      topLevelTuples
    );
    collect(
      pr.ast.descendantsOfType(Ast.UnitDefn).filter(isTopLevel),
      topLevelUnits
    );
    collect(
      pr.ast.descendantsOfType(Ast.TypeAliasDefn).filter(isTopLevel),
      topLevelAliases
    );
    collect(
      pr.ast.descendantsOfType(Ast.ConstIdentStmt).filter(isTopLevel),
      topLevelConsts,
      'const:'
    );
    collect(
      pr.ast.descendantsOfType(Ast.ErrorDefn).filter(isTopLevel),
      topLevelErrors,
      'error:'
    );
    collect(
      pr.ast.descendantsOfType(Ast.EventDefn).filter(isTopLevel),
      topLevelEvents,
      'event:'
    );
    // impl blocks travel with their type: include the target file's own and
    // any whose implemented type has been collected via imports
    for (const im of pr.ast
      .descendantsOfType(Ast.ImplDefn)
      .filter(isTopLevel)) {
      if (fromTarget || seenNames.has(im.name.value)) {
        topLevelImpls.push(im);
      }
    }
  }

  // make cg model
  const cg = contractAstToCg(contract, {
    onPlaceholder,
    namespaces: composition.namespaces,
    checkedQueries: composition.checkedQueries,
    topLevelStructs,
    topLevelEnums,
    topLevelConsts,
    topLevelTuples,
    topLevelUnits,
    topLevelImpls,
    topLevelAliases,
    topLevelErrors,
    topLevelEvents,
  });
  return cg.build();
}

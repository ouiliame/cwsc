import { AstNode } from './abstract-node';
import { Diagnostic, DiagnosticSeverity } from 'vscode-languageserver-types';
import { TextView, Range } from '../util/position';

export abstract class AstVisitor<T> {
  protected getVisitor(node: AstNode): ((node: AstNode) => T) | undefined {
    // The $kind discriminator survives bundling and minification.
    return Reflect.get(this, `visit${node.$kind}`) as ((node: AstNode) => T) | undefined;
  }

  defaultVisit(node: AstNode): T {
    throw new Error(`No visitor for ${node.$kind}`);
  }

  collect(values: T[]): T {
    throw new Error('Not implemented');
  }

  visitChildren(node: AstNode): T[] {
    return node.children.map((child) => this.visit(child));
  }

  visit(node: AstNode): T {
    let visitorFn = this.getVisitor(node);
    if (visitorFn !== undefined) {
      return visitorFn.call(this, node);
    } else {
      return this.defaultVisit(node);
    }
  }
}

export abstract class AstValidatorVisitor extends AstVisitor<Diagnostic[]> {
  abstract get SOURCE(): string;

  public readonly sourceText: TextView;
  constructor(
    sourceText: string | TextView,
    public readonly sourceFile: string | null = null
  ) {
    super();
    if (typeof sourceText === 'string') {
      this.sourceText = new TextView(sourceText);
    } else {
      this.sourceText = sourceText;
    }
  }

  makeError(node: AstNode, message: string): Diagnostic {
    return {
      message,
      range: this.rangeOfNode(node),
      severity: DiagnosticSeverity.Error,
      source: this.SOURCE,
    };
  }

  makeWarning(node: AstNode, message: string): Diagnostic {
    return {
      message,
      range: this.rangeOfNode(node),
      severity: DiagnosticSeverity.Warning,
      source: this.SOURCE,
    };
  }

  makeInfo(node: AstNode, message: string): Diagnostic {
    return {
      message,
      range: this.rangeOfNode(node),
      severity: DiagnosticSeverity.Information,
      source: this.SOURCE,
    };
  }

  makeHint(node: AstNode, message: string): Diagnostic {
    return {
      message,
      range: this.rangeOfNode(node),
      severity: DiagnosticSeverity.Hint,
      source: this.SOURCE,
    };
  }

  rangeOfNode(node: AstNode): Range {
    if (!node.$antlrParseRuleCtx) {
      throw new Error('Cannot get range for node without context');
    }
    return this.sourceText.rangeOfNode(node)!;
  }

  collect(values: Diagnostic[][]): Diagnostic[] {
    return values.flat();
  }

  defaultVisit(node: AstNode): Diagnostic[] {
    return this.collect(this.visitChildren(node));
  }
}

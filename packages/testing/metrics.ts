import type { Block, IfExpr, IfStmt } from '../compiler/src/ast';
import type { Span, TraceStep } from '../engine';
import type { Source } from './source';

type Branch = { line: number; column: number; yes: number; no: number };
type Profile = { calls: number; steps: number; max: number };
const entries = new Set([
  'ExecDefn',
  'InstantiateDefn',
  'QueryDefn',
  'MigrateDefn',
  'ReplyDefn',
  'InlineReply',
]);

// Count both outcomes even for empty blocks and implicit else arms. Wrapping
// the predicate evaluates it once. An exception hits neither marker. Markers
// are interpreter-only and never contribute to the step profile.
export class Metrics {
  readonly lines = new Map<number, number>();
  readonly branches: Branch[] = [];
  readonly profile = new Map<string, Profile>();
  readonly code: string;
  private probes = new Map<number, () => void>();
  private insertions = new Map<number, { at: number; length: number }[]>();
  private labels = new Map<string, string>();

  constructor(
    readonly source: Source,
    coverage: boolean
  ) {
    const { program } = source;
    const edits: { span: Span; prefix: boolean; branch: Branch }[] = [];
    for (const node of program.contract.body.walkDescendants()) {
      if (entries.has(node.$kind)) {
        const at = program.span(node);
        this.lines.set(at.line, 0);
        const kind =
          program.description.handlers.find((h) => h.span.start === at.start)
            ?.kind ?? 'reply';
        this.labels.set(at.line + ':' + at.column, kind);
      }
      if (node.$kind === 'Block')
        for (const stmt of (node as Block).stmts.toArray())
          this.lines.set(program.span(stmt).line, 0);
      if (coverage && (node.$kind === 'IfStmt' || node.$kind === 'IfExpr')) {
        const { line, column } = program.span(node);
        const branch = { line, column, yes: 0, no: 0 };
        this.branches.push(branch);
        const span = program.span((node as IfStmt | IfExpr).pred);
        edits.push(
          { span, prefix: true, branch },
          { span, prefix: false, branch }
        );
      }
    }
    const offset = (e: (typeof edits)[number]) =>
      e.prefix ? e.span.start : e.span.end;
    let text = '',
      cursor = 0;
    for (const e of edits.sort((a, b) => offset(a) - offset(b))) {
      const { span, prefix, branch } = e;
      const pos = offset(e);
      text += program.source.slice(cursor, pos);
      cursor = pos;
      // A lone `true` after a grouped existence check parses as a struct field.
      const part = prefix ? '(if (' : ') { 1 == 1 } else { 0 == 1 })';
      if (!prefix) {
        this.probes.set(
          text.length + part.indexOf('1 == 1'),
          () => branch.yes++
        );
        this.probes.set(
          text.length + part.indexOf('0 == 1'),
          () => branch.no++
        );
      }
      const line = prefix ? span.line : span.endLine;
      const inserts = this.insertions.get(line) ?? [];
      inserts.push({ at: text.length, length: part.length });
      this.insertions.set(line, inserts);
      text += part;
    }
    this.code = text + program.source.slice(cursor);
  }

  location(span: Span) {
    const { file, line, text } = this.source.lines[span.line - 1];
    let column = span.column;
    for (const edit of this.insertions.get(span.line) ?? [])
      if (edit.at < span.start)
        column -= Math.min(edit.length, span.start - edit.at);
    return { file, line, text, column };
  }

  // Attribute helper work to its caller and a nested message to its own
  // handler. Depth distinguishes reentrant calls. Rollback is a host record.
  record(trace: TraceStep[], count: boolean) {
    const frames: {
      row: Profile;
      steps: number;
      depth: number;
      handler: string;
    }[] = [];
    const visible: TraceStep[] = [];
    for (const step of trace) {
      const probe = this.probes.get(step.span.start);
      if (probe && step.kind === 'ExprStmt') {
        if (count) probe();
        continue;
      }
      visible.push(step);
      if (!count || step.kind === 'rollback') continue;
      const { line } = step.span;
      if (this.lines.has(line)) this.lines.set(line, this.lines.get(line)! + 1);
      // A helper increases depth without an entry step. Charge it to the
      // nearest open entry instead of dropping everything below depth zero.
      const entering = entries.has(step.kind);
      while (frames.length) {
        const top = frames.at(-1)!;
        if (
          top.depth < step.depth ||
          (!entering &&
            top.depth === step.depth &&
            top.handler === step.handler)
        )
          break;
        frames.pop();
      }
      if (entering) {
        const kind = this.labels.get(
          line + ':' + this.location(step.span).column
        );
        const key = kind === step.handler ? kind : kind + ' #' + step.handler;
        const row = this.profile.get(key) ?? { calls: 0, steps: 0, max: 0 };
        row.calls++;
        this.profile.set(key, row);
        frames.push({
          row,
          steps: 0,
          depth: step.depth,
          handler: step.handler,
        });
      }
      const current = frames.at(-1);
      if (current) {
        current.row.steps++;
        current.row.max = Math.max(current.row.max, ++current.steps);
      }
    }
    return visible;
  }

  report(coverage: boolean, profile: boolean) {
    const out: string[] = [];
    if (coverage) {
      for (const file of new Set(this.source.lines.map((l) => l.file))) {
        const loc = (n: number) => this.source.lines[n - 1];
        const lines = [...this.lines].filter(([n]) => loc(n).file === file);
        if (!lines.length) continue;
        const missed = lines
          .filter(([, hits]) => !hits)
          .map(([n]) => loc(n).line)
          .sort((a, b) => a - b);
        const arms = this.branches.filter((b) => loc(b.line).file === file);
        const missing = arms.flatMap((b) =>
          [...(!b.yes ? ['true'] : []), ...(!b.no ? ['false'] : [])].map(
            (arm) => loc(b.line).line + ':' + b.column + ' ' + arm
          )
        );
        out.push(
          `  ${file}   lines ${lines.length - missed.length}/${lines.length}   branches ${2 * arms.length - missing.length}/${2 * arms.length}`
        );
        if (missed.length)
          out.push('    uncovered lines     ' + missed.join(', '));
        if (missing.length)
          out.push('    missing branches    ' + missing.join(', '));
      }
    }
    if (profile) {
      const rows = [...this.profile].sort((a, b) => b[1].steps - a[1].steps);
      const width = Math.max(18, ...rows.map(([name]) => name.length));
      const row = (name: string, ...numbers: (number | string)[]) =>
        '  ' +
        name.padEnd(width) +
        ' ' +
        numbers.map((n) => String(n).padStart(8)).join(' ');
      out.push(row('handler', 'calls', 'steps', 'mean', 'max'));
      for (const [name, p] of rows)
        out.push(
          row(name, p.calls, p.steps, (p.steps / p.calls).toFixed(1), p.max)
        );
    }
    return out;
  }
}

// Use the original column for the LCOV block ID. A base contract can appear
// in more than one consumer and overrides can remove some of its handlers.
export function lcov(reports: Metrics[]) {
  const files = new Map<
    string,
    { lines: Map<number, number>; arms: Map<string, number> }
  >();
  for (const report of reports) {
    for (const [n, hits] of report.lines) {
      const { file, line } = report.source.lines[n - 1];
      const totals = files.get(file) ?? { lines: new Map(), arms: new Map() };
      totals.lines.set(line, (totals.lines.get(line) ?? 0) + hits);
      files.set(file, totals);
    }
    for (const b of report.branches) {
      const { file, line } = report.source.lines[b.line - 1];
      const arms = files.get(file)!.arms;
      for (const [index, count] of [b.yes, b.no].entries()) {
        const key = [line, b.column, index].join(',');
        arms.set(key, (arms.get(key) ?? 0) + count);
      }
    }
  }
  const lines: string[] = [];
  for (const [name, totals] of files) {
    lines.push('SF:' + name);
    for (const [n, hits] of [...totals.lines].sort((a, b) => a[0] - b[0]))
      lines.push(`DA:${n},${hits}`);
    lines.push(
      'LF:' + totals.lines.size,
      'LH:' + [...totals.lines.values()].filter(Boolean).length
    );
    for (const [arm, count] of totals.arms) lines.push(`BRDA:${arm},${count}`);
    lines.push(
      'BRF:' + totals.arms.size,
      'BRH:' + [...totals.arms.values()].filter(Boolean).length,
      'end_of_record'
    );
  }
  return lines.join('\n') + '\n';
}

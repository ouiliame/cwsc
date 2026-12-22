import {
  Decoration,
  EditorView,
  EditorState,
  StateField,
  StateEffect,
  locate,
  setDiagnostics,
  sourceState,
  showFile,
  position,
  type Issue,
} from '../playground/editors';
import { ask } from './session';
import { $, esc } from './ui';
import type { Analysis, AstRow, Description } from './types';
import Compiler from '@/utils/compiler.worker?worker';

const mark = StateEffect.define<number>();
const highlight = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(mark))
        return e.value
          ? Decoration.set([
              Decoration.line({ class: 'st-highlight' }).range(tr.state.doc.line(e.value).from),
            ])
          : Decoration.none;
    }
    return tr.docChanged ? Decoration.none : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

// Let CodeMirror render the target viewport before measuring wrapped lines.
// A custom scroll handler keeps the document and the trace controls still.
const localScroll = EditorView.scrollHandler.of((view, range, opts) => {
  if (opts.y !== 'center') return false;
  const block = view.lineBlockAt(range.head);
  const height = view.scrollDOM.clientHeight;
  const pad = Math.min(2 * view.defaultLineHeight, height / 4);
  view.scrollDOM.scrollTop = block.bottom < height - pad ? 0 : Math.max(0, block.top - height * 0.36);
  return true;
});

function focusLine(view: EditorView, n: number, cursor = false) {
  const row = view.state.doc.line(Math.min(Math.max(n, 1), view.state.doc.lines));
  view.dispatch({
    effects: n ? [mark.of(row.number), EditorView.scrollIntoView(row.from, { y: 'center' })] : [mark.of(0)],
    selection: cursor ? { anchor: row.from } : undefined,
  });
}

type Item = { line: number; end: number; rust: number; label: string };
function symbols(model: Description, tree: AstRow[], rust: string): Item[] {
  const lines = rust.split('\n');
  const find = (name: string) => lines.findIndex((l) => l.includes(name)) + 1;
  const fields = model.state.map((s) => {
    const node = tree.find((n) => /^State(Item|Map)Defn$/.test(n.kind) && n.name === s.name);
    return {
      line: node?.line ?? 1,
      end: node?.end ?? 1,
      rust: find('const ' + s.name.toUpperCase() + ':'),
      label: s.name + (s.keyType ? '[' + s.keyType + ']' : '') + ': ' + s.type,
    };
  });
  return [
    ...fields,
    ...model.handlers.map((h) => {
      const fn = ['instantiate', 'migrate'].includes(h.kind) ? h.kind : h.kind + '_' + h.name;
      return {
        line: h.span.line,
        end: h.span.endLine,
        rust: find('fn ' + fn + '_impl('),
        label:
          (h.name === h.kind ? '#' : h.kind + ' #') +
          h.name +
          '(' +
          h.params.map((p) => p.name + ': ' + p.type).join(', ') +
          ')',
      };
    }),
  ];
}

export function createEditor(
  onEdit: (value: string) => void,
  onAnalysis: (analysis: Analysis | undefined) => void
) {
  const main = $('#main'),
    editor = new EditorView({ parent: $('#source-view') });
  const output = new EditorView({ parent: $('#output') });
  let timer = 0,
    revision = 0,
    worker: Worker | undefined,
    compiling = false;
  let items: Item[] = [],
    tree: AstRow[] = [];
  let active = 0;
  const states = new WeakMap<object, typeof editor.state>();
  let key: object | undefined;
  let currentText = '';
  const viewing = () => !$('#pipeline').hidden;

  function select(line: number, origin: 'tree' | 'rust' | 'source' = 'tree', treeIndex?: number) {
    active = line;
    if (!viewing()) return;
    const item = items.find((s) => line >= s.line && line <= s.end);
    const node = treeIndex ?? tree.findIndex((n) => n.line === line);
    for (const [selector, index] of [
      ['#model', items.indexOf(item!)],
      ['#tree', node],
    ] as const) {
      const container = $(selector + ' .st-scroll');
      if (!container) continue;
      container.querySelector('.selected')?.classList.remove('selected');
      const current = container.children[index] as HTMLElement;
      if (current) {
        current.classList.add('selected');
        const top = current.offsetTop - container.scrollTop;
        if (top < 0 || top + current.offsetHeight > container.clientHeight)
          container.scrollTop = current.offsetTop - container.clientHeight / 3;
      }
    }
    if (origin !== 'source') focusLine(editor, line);
    else editor.dispatch({ effects: mark.of(line) });
    if (origin !== 'rust') focusLine(output, item?.rust || 0);
    else output.dispatch({ effects: mark.of(item?.rust || 0) });
  }

  function pipeline(analysis: Analysis, rust: string) {
    tree = analysis.tree;
    items = analysis.description ? symbols(analysis.description, tree, rust) : [];
    const list = (id: string, title: string, rows: string[]) => {
      $(id).innerHTML =
        `<div class="st-bar">${title}</div><div class="st-scroll">${rows.join('') || '<p>Waiting for valid source.</p>'}</div>`;
    };
    list(
      '#tree',
      'Syntax tree',
      tree.map(
        (n, i) =>
          `<button data-act="node" data-value="${i}" style="padding-left:${12 + 10 * n.depth}px"><small>${n.line}</small> ${esc(n.kind)} <b>${esc(n.name)}</b></button>`
      )
    );
    list(
      '#model',
      'Contract model',
      items.map(
        (s, i) =>
          `<button data-act="model" data-value="${i}">${esc(s.label)}${s.rust ? ' <small>→ L' + s.rust + '</small>' : ''}</button>`
      )
    );
    showFile(output, rust, 'rust');
    function rustSelection(offset: number) {
      if (!viewing()) return;
      const doc = output.state.doc;
      const n = doc.lineAt(offset).number;
      const item = items.filter((i) => i.rust && i.rust <= n).sort((a, b) => b.rust - a.rust)[0];
      if (!item) return;
      const first = doc.line(item.rust).text;
      const body = doc.sliceString(doc.line(item.rust).from, doc.line(n).from);
      if (n !== item.rust && (!first.includes('fn ') || /\n        }\n/.test(body))) return;
      queueMicrotask(() => select(item.line, 'rust'));
    }
    output.dispatch({
      effects: StateEffect.appendConfig.of([
        highlight,
        localScroll,
        EditorView.domEventHandlers({
          click(event, view) {
            const offset = view.posAtCoords({ x: event.clientX, y: event.clientY });
            if (offset != null) rustSelection(offset);
          },
        }),
        EditorView.updateListener.of((update) => {
          if (update.selectionSet) rustSelection(update.state.selection.main.head);
        }),
      ]),
    });
    if (viewing()) select(active || items.find((s) => s.label.startsWith('exec '))?.line || 1);
  }

  function compile(text: string, delay = 0) {
    const id = ++revision;
    const status = $('#diagnostic');
    status.textContent = 'Checking…';
    // Reuse the initialized formatter between edits. Discard an in-flight
    // worker only when its untagged response would race a newer revision.
    if (compiling) {
      worker?.terminate();
      worker = undefined;
      compiling = false;
    }
    clearTimeout(timer);
    onAnalysis(undefined);
    timer = window.setTimeout(async () => {
      try {
        const analysis = await ask<Analysis & { text: string }>({ type: 'analyse', source: text });
        if (revision !== id) return;
        onAnalysis(analysis);
        const url = main.dataset.compiler;
        if (!url) throw Error('Compiler unavailable');
        worker ??= new Compiler();
        compiling = true;
        const finish = ({ data }: MessageEvent<{ diagnostics: Issue[]; files: Record<string, string> }>) => {
          if (revision !== id) return;
          compiling = false;
          const issues = data.diagnostics;
          if (!issues.length && analysis.error)
            issues.push({
              line: analysis.line ?? 1,
              column: 1,
              severity: 'warning',
              message: analysis.error,
            });
          editor.dispatch(
            setDiagnostics(
              editor.state,
              issues.map((issue) => locate(editor.state.doc, issue))
            )
          );
          status.innerHTML = issues.length
            ? issues
                .map(
                  (issue) =>
                    `<button class="st-error" data-act="issue" data-value="${issue.line}">L${issue.line}:${issue.column} ${esc(issue.message)}</button>`
                )
                .join('')
            : '<span class="ok">✓</span> No diagnostics';
          pipeline(analysis, data.files['src/lib.rs'] ?? '');
        };
        worker.onmessage = finish;
        worker.onerror = () => {
          status.textContent = 'Compiler unavailable';
        };
        worker.postMessage({ url, source: analysis.text });
      } catch (e) {
        status.textContent = String(e);
      }
    }, delay);
  }

  function changed() {
    currentText = editor.state.doc.toString();
    active = 0;
    onEdit(currentText);
    compile(currentText, 170);
  }
  function open(file: object, text: string, readOnly = false) {
    if (key === file && currentText === text) return;
    if (key) states.set(key, editor.state);
    key = file;
    currentText = text;
    active = 0;
    const old = states.get(file);
    if (old && old.doc.toString() === text) editor.setState(old);
    else {
      editor.setState(sourceState(main, text, changed, () => compile(currentText)));
      editor.dispatch({
        effects: StateEffect.appendConfig.of([
          highlight,
          localScroll,
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
          EditorView.updateListener.of((update) => {
            if (update.selectionSet && !update.docChanged && viewing()) {
              const line = update.state.doc.lineAt(update.state.selection.main.head).number;
              queueMicrotask(() => select(line, 'source'));
            }
          }),
        ]),
      });
    }
    position(main, editor.state);
    compile(text);
  }

  return {
    open,
    highlight: (n: number) => {
      active = n;
      focusLine(editor, n);
    },
    select: () => select(active || items.find((i) => i.label.startsWith('exec '))?.line || 1),
    jump(act: string, value: number) {
      if (act === 'node') select(tree[value].line, 'tree', value);
      if (act === 'model') select(items[value].line);
      if (act === 'issue') {
        focusLine(editor, value, true);
        editor.focus();
      }
    },
  };
}

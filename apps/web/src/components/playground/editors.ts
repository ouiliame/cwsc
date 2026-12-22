import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { rust } from '@codemirror/lang-rust';
import { bracketMatching, codeFolding, foldEffect, foldKeymap, indentOnInput, StreamLanguage } from '@codemirror/language';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { nextDiagnostic, setDiagnosticsEffect, type Diagnostic } from '@codemirror/lint';
import { searchKeymap } from '@codemirror/search';
import { EditorState, type Text } from '@codemirror/state';
import { EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view';
import { cwscript, palette } from './language';

export type Issue = Pick<Diagnostic, 'message' | 'severity'> & { line: number; column: number };

const common = [
  lineNumbers(), palette, EditorView.lineWrapping, bracketMatching(),
  keymap.of(searchKeymap),
];

export function sourceState(root: HTMLElement, doc: string, changed: () => void, compile: () => void) {
  return EditorState.create({ doc, extensions: [
    common, cwscript(JSON.parse(root.dataset.grammar!)),
    EditorState.tabSize.of(2), history(), closeBrackets(), indentOnInput(),
    highlightActiveLine(), highlightActiveLineGutter(),
    EditorView.contentAttributes.of({
      'aria-label': 'CWScript source', spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off',
    }),
    keymap.of([
      { key: 'Ctrl-Enter', run: () => { compile(); return true; } },
      { key: 'Meta-Enter', run: () => { compile(); return true; } },
      { key: 'F8', run: nextDiagnostic },
      ...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap,
    ]),
    EditorView.updateListener.of(update => {
      if (update.docChanged) changed();
      if (update.docChanged || update.selectionSet) position(root, update.state);
    }),
    // Drop old marks in the same transaction as an edit, before the worker replies.
    EditorState.transactionExtender.of(tr => tr.docChanged
      ? { effects: setDiagnosticsEffect.of([]) } : null),
  ] });
}

export function position(root: HTMLElement, state: EditorState) {
  const offset = state.selection.main.head;
  const line = state.doc.lineAt(offset);
  root.querySelector('#position')!.textContent = 'Ln ' + line.number + ', Col ' + (offset - line.from + 1);
}

export function locate(doc: Text, { message, severity, line, column }: Issue): Diagnostic {
  // ANTLR counts code points from 1 in the public API. CodeMirror uses UTF-16
  // offsets from 0. Keep EOF diagnostics on the final (possibly empty) line.
  const row = doc.line(Math.min(doc.lines, Math.max(1, line)));
  const offset = Array.from(row.text).slice(0, Math.max(0, column - 1)).join('').length;
  const from = row.from + offset;
  const token = row.text.slice(offset).match(/^[$#%]?\w+!?|^./u)?.[0] ?? '';
  return { from, to: from + token.length, severity, message };
}

export function showFile(view: EditorView, text: string, language: 'rust' | 'toml') {
  const isRust = language === 'rust';
  view.setState(EditorState.create({
    doc: text,
    extensions: [
      common, isRust ? rust() : StreamLanguage.define(toml),
      EditorState.readOnly.of(true), EditorView.editable.of(false),
      EditorView.contentAttributes.of({
        tabindex: '0', 'aria-readonly': 'true', 'aria-label': isRust ? 'Generated Rust' : 'Generated Cargo.toml',
      }),
      codeFolding(), keymap.of([...foldKeymap, ...defaultKeymap]),
    ],
  }));
  // Collapse only the generated allow-list. The line numbers and clipboard
  // still refer to the complete file, including every lint attribute.
  const prelude = isRust && /^#!\[allow\(\n[^)]*\n\)\]/.exec(text);
  if (prelude) {
    view.dispatch({ effects: foldEffect.of({ from: '#![allow('.length, to: prelude[0].length - 2 }) });
  }
  view.scrollDOM.scrollTop = 0;
}

export function outline(select: HTMLSelectElement, text: string) {
  select.replaceChildren(new Option('Jump to Rust…', ''));
  for (const match of text.matchAll(/^ *pub (mod|fn|enum|struct|const) (\w+)/gm)) {
    const [, kind, name] = match;
    select.add(new Option(kind + ' ' + name, String(match.index)));
  }
}

// Keep both editor surfaces on the same CodeMirror module instances.
export { EditorView, Decoration } from '@codemirror/view';
export { EditorState, StateEffect, StateField } from '@codemirror/state';
export { setDiagnostics } from '@codemirror/lint';

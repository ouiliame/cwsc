import { setDiagnostics } from '@codemirror/lint';
import { EditorView } from '@codemirror/view';
import CompilerWorker from '@/utils/compiler.worker?worker';
import { locate, outline, position, showFile, sourceState, type Issue } from './editors';

type Compilation = { files: Record<string, string>; diagnostics: Issue[] };

export function playground(root: HTMLElement) {
  const find = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const picker = find<HTMLSelectElement>('#example');
  const reset = find<HTMLButtonElement>('#reset');
  const share = find<HTMLButtonElement>('#share');
  const jump = find<HTMLSelectElement>('.pg-jump select');
  const copy = find<HTMLButtonElement>('.pg-output-bar [data-copy]');
  const compile = find<HTMLButtonElement>('#compile');
  const issues = find('#issues');
  const diagnostics = find('#diagnostics');
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role=tab]')];
  const narrow = matchMedia('(max-width: 840px)');
  const editor = new EditorView({ parent: find('#editor') });
  const rust = new EditorView({ parent: find('#rust') });
  const cargo = new EditorView({ parent: find('#cargo') });
  const panes = [editor, rust, cargo];
  const drafts = new Map<string, string>();
  let active: HTMLOptionElement;
  let selected = 1;
  let generated = false;
  let worker: Worker | undefined;
  let delay: number;
  let timeout: number;
  let busy = false;
  let notice: number;
  showFile(rust, '', 'rust');
  showFile(cargo, '', 'toml');

  if (/Mac|iPhone|iPad/.test(navigator.userAgent)) find('#compile kbd').textContent = '⌘ ↵';

  function select(index: number) {
    selected = index;
    tabs.forEach((tab, i) => {
      tab.ariaSelected = String(i === index);
      tab.disabled = i !== 0 && !generated && !diagnostics.hidden;
      tab.tabIndex = i === index ? 0 : -1;
      const pane = find('#' + tab.getAttribute('aria-controls'));
      pane.hidden = i !== index && (narrow.matches || i !== 0);
      if (!pane.hidden) panes[i].requestMeasure();
    });
    const view = panes[index];
    const label = ['CWScript', 'src/lib.rs', 'Cargo.toml'][index];
    copy.disabled = index === 0 ? !view.state.doc.length : !generated;
    copy.title = 'Copy ' + label;
    copy.setAttribute('aria-label', copy.title);
    copy.dataset.copy = copy.disabled ? '' : view.state.doc.toString();
    find('#output-lines').textContent = copy.disabled ? '' : lines(view);
    find('.pg-jump').hidden = !generated || index !== 1;
  }

  function layout() {
    const one = narrow.matches;
    tabs[0].hidden = !one;
    const source = find('#editor');
    source.setAttribute('role', one ? 'tabpanel' : 'region');
    source.setAttribute('aria-labelledby', one ? 'source-tab' : 'filename');
    select(one ? 0 : selected || 1);
  }
  narrow.addEventListener('change', layout);
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(i));
    tab.addEventListener('keydown', event => {
      const first = narrow.matches ? 0 : 1;
      const index = { Home: first, End: 2, ArrowLeft: i === first ? 2 : i - 1,
        ArrowRight: i === 2 ? first : i + 1 }[event.key];
      if (index === undefined || tabs[index].disabled) return;
      event.preventDefault();
      select(index);
      tabs[index].focus();
    });
  });

  jump.addEventListener('change', () => {
    const offset = Number(jump.value);
    rust.dispatch({ selection: { anchor: offset }, effects: EditorView.scrollIntoView(offset, { y: 'start' }) });
    rust.focus();
  });
  function lines(view: EditorView) {
    const doc = view.state.doc;
    const count = doc.lines - Number(!doc.line(doc.lines).length);
    return count + (count === 1 ? ' line' : ' lines');
  }
  function updateSource() {
    const text = editor.state.doc.toString();
    find<HTMLAnchorElement>('#open-studio').hash = 'code=' + encodeURIComponent(text);
    reset.disabled = text === active.dataset.source;
    find('#source-lines').textContent = lines(editor);
    const copySource = find<HTMLButtonElement>('.pg-source-bar [data-copy]');
    copySource.dataset.copy = text;
    copySource.disabled = !text;
    find('.pg-link').hidden = true;
    find('#filename').textContent = (active.value === 'SmallCounter' ? 'Counter' : active.value) + '.cws';
  }

  function status(message: string, kind = 'pending') {
    issues.textContent = message;
    root.dataset.status = kind;
  }
  function cancel() {
    clearTimeout(delay);
    clearTimeout(timeout);
    if (busy) {
      worker?.terminate();
      worker = undefined;
    }
    busy = false;
  }
  function clearResult() {
    diagnostics.hidden = true;
    diagnostics.replaceChildren();
    if (generated) {
      showFile(rust, '', 'rust');
      showFile(cargo, '', 'toml');
      generated = false;
    }
    select(selected);
  }
  function changed() {
    cancel();
    updateSource();
    clearResult();
    status('Source changed');
    delay = window.setTimeout(run, 500);
  }
  function failure(message: string) {
    cancel();
    clearResult();
    status(message, 'error');
  }
  function run() {
    cancel();
    busy = true;
    status('Compiling…');
    try {
      worker ??= new CompilerWorker();
      const current = worker;
      current.onerror = () => {
        if (worker === current) failure('Compiler unavailable. Compile again to retry.');
      };
      current.onmessage = ({ data }: MessageEvent<Compilation>) => {
        if (worker !== current) return;
        clearTimeout(timeout);
        busy = false;
        render(data);
      };
      timeout = window.setTimeout(() => failure('Compilation timed out. A smaller file may help.'), 20000);
      current.postMessage({
        url: new URL(root.dataset.compiler!, location.origin).href,
        source: editor.state.doc.toString(),
      });
    } catch {
      failure('This browser could not start the compiler worker.');
    }
  }
  function render({ files, diagnostics: reports }: Compilation) {
    const source = editor.state;
    const ranges = reports.map(report => locate(source.doc, report));
    editor.dispatch(setDiagnostics(source, ranges));
    diagnostics.replaceChildren();
    diagnostics.hidden = reports.length === 0;
    for (const [i, report] of reports.entries()) {
      const button = document.createElement('button');
      const where = document.createElement('strong');
      where.textContent = report.severity + ' ' + report.line + ':' + report.column;
      const message = document.createElement('span');
      message.textContent = report.message;
      button.append(where, ' ', message);
      if (!files['src/lib.rs']) {
        const { from, to } = ranges[i];
        const row = source.doc.lineAt(from);
        const excerpt = document.createElement('span');
        excerpt.className = 'pg-offense';
        const mark = document.createElement('mark');
        mark.textContent = source.sliceDoc(from, to) || ' ';
        excerpt.append(source.sliceDoc(row.from, from), mark, source.sliceDoc(to, row.to));
        button.append(excerpt);
      }
      button.addEventListener('click', () => {
        if (narrow.matches) select(0);
        const { from, to } = ranges[i];
        editor.dispatch({ selection: { anchor: from, head: to }, scrollIntoView: true });
        editor.focus();
      });
      diagnostics.append(button);
    }

    generated = !!files['src/lib.rs'];
    showFile(rust, files['src/lib.rs'] ?? '', 'rust');
    showFile(cargo, files['Cargo.toml'] ?? '', 'toml');
    outline(jump, files['src/lib.rs'] ?? '');
    if (!generated) {
      status('Compilation failed', 'error');
      if (narrow.matches) select(0);
    } else if (reports.length) {
      status('Rust generated with diagnostics', 'warning');
    } else {
      status('Rust generated', 'success');
    }
    select(selected);
  }

  function load(option: HTMLOptionElement, restore = true) {
    cancel();
    if (active?.isConnected) drafts.set(active.value, editor.state.doc.toString());
    active = option;
    picker.value = option.value;
    const doc = (restore ? drafts.get(active.value) : null) ?? active.dataset.source!;
    editor.setState(sourceState(root, doc, changed, run));
    editor.scrollDOM.scrollTop = 0;
    position(root, editor.state);
    updateSource();
    layout();
    clearResult();
    // Only the exact unmodified starter can reuse the build-time result.
    if (option.dataset.initial && doc === option.dataset.source) render(JSON.parse(option.dataset.initial));
    else run();
  }
  function fromUrl() {
    const code = new URLSearchParams(location.hash.slice(1)).get('code');
    if (code === null) {
      if (!active || !location.hash) load(picker.querySelector('option[value="SmallCounter"]')!);
      return;
    }
    const known = [...picker.options].find(option => option.dataset.source === code);
    if (known) return load(known, false);
    const shared = new Option('Shared source', 'Shared');
    shared.dataset.source = code;
    picker.querySelector('option[value="Shared"]')?.remove();
    picker.prepend(shared);
    load(shared, false);
  }
  window.addEventListener('hashchange', fromUrl);
  picker.addEventListener('change', () => {
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    load(picker.selectedOptions[0]);
  });
  compile.addEventListener('click', run);
  reset.addEventListener('click', () => {
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: active.dataset.source! },
      selection: { anchor: 0 }, scrollIntoView: true,
    });
    if (narrow.matches) select(0);
    run();
  });
  share.addEventListener('click', async () => {
    const url = new URL(location.href);
    url.hash = 'code=' + encodeURIComponent(editor.state.doc.toString());
    history.replaceState(null, '', url);
    try {
      await navigator.clipboard.writeText(url.href);
      clearTimeout(notice);
      find('#share-status').textContent = 'Link copied';
      notice = window.setTimeout(() => { find('#share-status').textContent = ''; }, 1800);
    } catch {
      find('.pg-link').hidden = false;
      const input = find<HTMLInputElement>('#share-url');
      input.value = url.href;
      input.select();
    }
  });
  find('.pg-link button').addEventListener('click', () => {
    find('.pg-link').hidden = true;
    share.focus();
  });
  fromUrl();
}

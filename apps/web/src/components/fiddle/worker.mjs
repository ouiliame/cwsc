import { session } from './runtime.mjs';

const editors = new Map();
self.onmessage = ({ data: { key, source, config, action, version } }) => {
  try {
    if (source !== undefined) {
      editors.delete(key);
      editors.set(key, session(source, config));
    }
    const editor = editors.get(key);
    const view = action ? editor.run(...action) : editor.initial;
    self.postMessage({ key, version, view });
  } catch (error) {
    const at = error.span ? 'Line ' + error.span.line + '  ' : '';
    self.postMessage({ key, version, error: at + error.message });
  }
};

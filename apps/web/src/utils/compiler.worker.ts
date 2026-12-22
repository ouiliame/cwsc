self.onmessage = async ({ data: { url, source } }) => {
  try {
    const { compile } = await import(/* @vite-ignore */ url);
    self.postMessage(compile(source));
  } catch {
    self.postMessage({
      files: {}, diagnostics: [{ line: 1, column: 1, severity: 'error', message: 'Could not load or run the compiler.' }],
    });
  }
};

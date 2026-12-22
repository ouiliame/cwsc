// antlr4ts calls require('assert') as a function. Bun's browser polyfill
// exposes a namespace object to CommonJS consumers.
module.exports = function assert(condition, message) {
  if (!condition) throw new Error(message || 'ANTLR assertion failed');
};

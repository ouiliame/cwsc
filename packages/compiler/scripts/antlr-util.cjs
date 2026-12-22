// antlr4ts BitSet uses only this symbol. Bun 1.2 browser builds omit
// util.inspect, so the class would throw while the module loads.
exports.inspect = { custom: Symbol.for('nodejs.util.inspect.custom') };

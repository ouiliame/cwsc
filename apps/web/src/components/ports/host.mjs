import { Chain as Local } from '@cwscript/engine';
export { inspect } from '@cwscript/engine';

// Each editor owns a worker. Pick its local chain before CWFiddle starts.
let Host = Local;
export function select(host = Local) { Host = host; }
export function Chain() { return new Host(); }

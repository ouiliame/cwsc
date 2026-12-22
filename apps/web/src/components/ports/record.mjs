// Use the browser host so the recorded trace includes the same service replies.
import { examples } from './examples';
import { start } from './mocks.mjs';

const plots = {};
for (const [id, [name]] of Object.entries(examples)) {
  const live = start(id);
  const action = live.actions.find(a => a.name === name);
  if (!action) throw Error(id + ' has no ' + name);
  const result = live.run(name, live.sender, action.input, action.funds);
  if (!result.ok) throw Error(id + ': ' + result.result);
  const lines = [...result.trace.matchAll(/^L(\d+) /gm)].map(m => Number(m[1]));
  if (!lines.length) throw Error(id + ' has no source trace');
  plots[id] = { name, lines };
}
export default plots;

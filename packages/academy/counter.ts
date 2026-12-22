import { exercises } from './data';
import checks from './checks/counter.json' with { type: 'json' };
const lesson = exercises(checks);

const count = '  query #count() -> U32 { return $state.count; }';
const advance = '  exec #print() { $state.count += 1; }';
const add = '  exec #print(copies: U32) { $state.count += copies; }';

function counter(init: string, handler = '') {
  return `contract Counter {
  state { count: U32 }

  #instantiate${init}
${handler && handler + '\n'}${count}
}
`;
}

const fromInput = '(start: U32) { $state.count = start; }';

export default [
  lesson(
    '01-first-run',
    'Initialize a counter',
    counter('() { $state.count = 10; }'),
    '$state.count = 10',
    '$state.count = 0'
  ),

  lesson(
    '02-query',
    'Query the stored count',
    counter(fromInput),
    'return $state.count',
    'return 0'
  ),

  lesson(
    '03-execute',
    'Increment the count in an execute handler',
    counter(fromInput, advance),
    '$state.count += 1',
    '$state.count = 1'
  ),

  lesson(
    '04-message',
    'Read a JSON message parameter',
    counter(fromInput, add),
    '+= copies',
    '+= 1'
  ),

  lesson(
    '05-instances',
    'Set defaults for separate contract instances',
    counter('(start: U32?) { $state.count = start ?? 0; }', add),
    'start ?? 0',
    '0'
  ),
];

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
    'One stored number',
    counter('() { $state.count = 10; }'),
    '$state.count = 10',
    '$state.count = 0'
  ),

  lesson(
    '02-query',
    'A read-only query',
    counter(fromInput),
    'return $state.count',
    'return 0'
  ),

  lesson(
    '03-execute',
    'A second transaction',
    counter(fromInput, advance),
    '$state.count += 1',
    '$state.count = 1'
  ),

  lesson(
    '04-message',
    'A print order in JSON',
    counter(fromInput, add),
    '+= copies',
    '+= 1'
  ),

  lesson(
    '05-instances',
    'Two counters at different addresses',
    counter('(start: U32?) { $state.count = start ?? 0; }', add),
    'start ?? 0',
    '0'
  ),
];

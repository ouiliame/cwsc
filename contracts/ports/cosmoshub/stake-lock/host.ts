import { Chain as Interpreter } from '../../../../packages/engine';
import { stargate } from './mock';
export { inspect } from '../../../../packages/engine';

export class Chain extends Interpreter {
  constructor() {
    super({}, { stargate });
  }
}

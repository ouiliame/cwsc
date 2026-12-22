import { Chain as Engine } from '../../../../../packages/engine';
export { inspect } from '../../../../../packages/engine';

// Expose only the newly created session to the mock bank callback controls.
export let current;
export class Chain extends Engine {
  constructor() {
    super({ chainId: 'mock-mantra' });
    current = this;
  }
}

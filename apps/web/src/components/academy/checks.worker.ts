import { evaluate, type Attempt } from './checks';

self.onmessage = ({ data }: MessageEvent<Attempt>) => self.postMessage(evaluate(data));

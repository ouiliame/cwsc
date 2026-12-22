export type Coin = { denom: string; amount: string };
// Pure local responses. Hooks must not perform external side effects.
export type Bindings = {
  customQuery?: (request: unknown) => unknown;
  customMessage?: (sender: string, message: unknown) => boolean;
  stargate?: (sender: string, typeUrl: string, value: string) => boolean;
};
export type Block = { chainId: string; height: number; time: number };
export type Span = {
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  start: number;
  end: number;
};
export type Event = {
  type: string;
  attributes: { key: string; value: string }[];
};
export type Message = {
  kind: string;
  target: string;
  msg: any;
  funds: Coin[];
  replyOn: 'never' | 'success' | 'error' | 'always';
  id: number;
  salt?: string;
  codeId?: number;
  admin?: string | null;
  label?: string;
};
export type Change = {
  address: string;
  path: string[];
  before: any;
  after: any;
};
export type TraceStep = {
  address: string;
  handler: string;
  kind: string;
  depth: number;
  span: Span;
  locals: Record<string, any>;
  diff: Change[];
  messages: Message[];
  events: Event[];
  error?: string;
};
export type Result = {
  ok: boolean;
  address: string;
  data: any;
  events: Event[];
  messages: Message[];
  trace: TraceStep[];
  error?: string;
  span?: Span;
};
export type Transaction = Result & {
  id: number;
  position: number;
  block: Block;
  kind: string;
  sender: string;
  msg: any;
  funds: Coin[];
};
export type Contract = {
  address: string;
  codeId: number;
  name: string;
  label: string;
  creator: string;
  admin: string | null;
  state: Record<string, any>;
};
export type Handler = {
  kind: 'instantiate' | 'exec' | 'query' | 'reply' | 'migrate' | 'sudo';
  name: string;
  params: { name: string; type: string; optional: boolean }[];
  span: Span;
};
export type Description = {
  name: string;
  handlers: Handler[];
  state: { name: string; type: string; keyType?: string }[];
};
export type Account = { address: string; balances: Coin[] };
export type Code = { codeId: number; name: string; source: string };
export type HistoryEntry = {
  position: number;
  kind: string;
  block: Block;
  tx?: Transaction;
};
export type InstantiateOptions = {
  label?: string;
  admin?: string | null;
  funds?: Coin[];
};

export class EngineError extends Error {
  constructor(
    message: string,
    public span: Span = {
      line: 1,
      column: 1,
      endLine: 1,
      endColumn: 1,
      start: 0,
      end: 0,
    }
  ) {
    super(message);
    this.name = 'EngineError';
  }
}

import type {
  Account,
  Block,
  Code,
  Coin,
  Contract,
  Description,
  Result,
  Transaction,
} from '../../../../../packages/engine/api';
import type { modes } from './config';
export type { Coin, Contract, Description, Result, Transaction };
export type Mode = keyof typeof modes;
export type File = { name: string; source: string };
export type Example = File & { id: string; sha256: string; description: Description };
export type Draft = { name: string; mode: Mode; log: string; pin?: { address: string; msg: object } };
export type Session = { version: 1; files: File[]; current: number; chains: Draft[]; selected: number };
export type Snapshot = {
  log: string;
  accounts: Account[];
  contracts: Contract[];
  codes: (Code & { description: Description; example?: string; original: string })[];
  block: Block;
  cursor: number;
  end: number;
  transactions: Transaction[];
  query?: Result;
  pinned?: Result;
};
export type Call = {
  kind: 'instantiate' | 'exec' | 'query';
  sender: string;
  address: string;
  msg: Record<string, unknown>;
  funds: Coin[];
  source: string;
};
export type Receipt =
  Transaction | (Result & Pick<Call, 'sender' | 'msg' | 'funds'> & { kind: 'query'; id?: never });
export type AstRow = { kind: string; name: string; line: number; end: number; depth: number };
export type Analysis = { tree: AstRow[]; description?: Description; error?: string; line?: number };

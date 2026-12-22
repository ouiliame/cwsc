import { VMInstance } from '@terran-one/cosmwasm-vm-js/dist/instance.js';
import { BasicKVIterStorage } from '@terran-one/cosmwasm-vm-js/dist/backend/storage.js';
import type { Block, Coin, Handler, Description } from '../engine/api.ts';
import { bytes, encodeBytes } from '../engine/value.ts';

export type Storage = BasicKVIterStorage['dict'];
export const emptyStorage = () => new BasicKVIterStorage().dict;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
export const binary = (value: string) => encodeBytes(encoder.encode(value));

// Rust's u64 is a bare JSON number. Keep its decimal digits across the JS boundary.
export function parse(text: string) {
  return JSON.parse(text, (_key: string, value: unknown, context?: { source: string }) => {
    if (typeof value !== 'number' || Number.isSafeInteger(value)) return value;
    if (!context?.source) throw Error('Lossless JSON integers require JSON.parse source support');
    return context.source;
  });
}
export const decode = (value: string) => parse(decoder.decode(bytes(value)));

function wire(msg: any, handler?: Handler) {
  const args = handler?.kind === 'instantiate' ? msg : msg?.[handler?.name ?? ''];
  return JSON.stringify(msg, function (key, value) {
    if (typeof value === 'number' && !Number.isSafeInteger(value))
      throw Error('Use a decimal string for integers above the safe JSON range');
    if (
      this === args &&
      typeof value === 'string' &&
      /^\d+$/.test(value) &&
      handler?.params.some((p) => p.name === key && p.type === 'U64')
    ) {
      if (Number.isSafeInteger(Number(value))) return Number(value);
      return (JSON as typeof JSON & { rawJSON(s: string): unknown }).rawJSON(value);
    }
    return value;
  });
}

// cw-storage-plus prefixes map namespaces and intermediate tuple keys with a
// big-endian u16 length. Items use bare UTF-8 keys. All fixtures store JSON.
export function state(dict: Storage, slots: Description['state']) {
  const result: Record<string, any> = Object.create(null);
  dict.forEach((value, key) => {
    let data = bytes(key);
    let node = result;
    function segment() {
      const end = 2 + new DataView(data.buffer, data.byteOffset, data.length).getUint16(0);
      const field = decoder.decode(data.subarray(2, end));
      node = node[field] ??= Object.create(null);
      data = data.subarray(end);
      return field;
    }
    // All catalog namespaces are shorter than 256 bytes. Only tuple keys
    // have another prefix. A string token ID may itself begin with a NUL.
    if (data[0] === 0) {
      const namespace = segment();
      const keyType = slots.find((slot) => slot.name === namespace)?.keyType;
      if (keyType?.startsWith('[')) segment();
    }
    node[decoder.decode(data)] = decode(value);
  });
  return result;
}

class ContractVM extends VMInstance {
  message?: object;
  handler?: Handler;
  // VM 0.2.16 sizes JSON by UTF-16 code units and logs normal missing-key
  // reads. Regions are byte buffers and an absent key is an ordinary None.
  override allocate_json(input: object) {
    return this.allocate_bytes(
      encoder.encode(input === this.message ? wire(input, this.handler) : JSON.stringify(input))
    );
  }
  override db_read(ptr: number) {
    const value = this.backend.storage.get(this.region(ptr).data);
    return value === null ? 0 : this.allocate_bytes(value).ptr;
  }
  override addr_validate(ptr: number) {
    const { str: name, length } = this.region(ptr);
    return length >= 3 && length <= 90 && name === name.toLowerCase()
      ? 0
      : this.allocate_str('Invalid local address').ptr;
  }
}

function unsupported(): never {
  throw Error('Unsupported VM host operation');
}

export function invoke(
  module: WebAssembly.Module,
  dict: Storage,
  address: string,
  block: Block,
  kind: 'instantiate' | 'execute' | 'query' | 'reply',
  msg: any,
  info: { sender: string; funds: Coin[] },
  handler: Handler | undefined,
  query: (req: any) => string
) {
  const storage = new BasicKVIterStorage(dict);
  const vm = new ContractVM({
    storage,
    backend_api: {
      bech32_prefix: 'local',
      canonical_address: unsupported,
      human_address: unsupported,
    },
    querier: {
      query_raw(request) {
        try {
          const ok = query(parse(decoder.decode(request)));
          return encoder.encode(JSON.stringify({ ok: { ok } }));
        } catch (error) {
          return encoder.encode(JSON.stringify({ ok: { error: (error as Error).message } }));
        }
      },
    },
  });
  // VMInstance.build is async. Use its host functions with the synchronous
  // WebAssembly constructor so a contract can query another in the same call.
  vm.message = msg;
  vm.handler = handler;
  const readOnly = kind === 'query';
  vm.instance = new WebAssembly.Instance(module, {
    env: {
      abort: vm.abort.bind(vm),
      debug: vm.debug.bind(vm),
      addr_validate: vm.addr_validate.bind(vm),
      addr_canonicalize: unsupported,
      addr_humanize: unsupported,
      query_chain: vm.query_chain.bind(vm),
      db_read: vm.db_read.bind(vm),
      db_write: readOnly ? unsupported : vm.db_write.bind(vm),
      db_remove: readOnly ? unsupported : vm.db_remove.bind(vm),
      db_scan: unsupported,
      db_next: unsupported,
      ed25519_verify: unsupported,
      ed25519_batch_verify: unsupported,
      secp256k1_verify: unsupported,
      secp256k1_recover_pubkey: unsupported,
    },
  });
  const env = {
    block: {
      height: block.height,
      time: (BigInt(block.time) * 1_000_000_000n).toString(),
      chain_id: block.chainId,
    },
    contract: { address },
    transaction: null,
  };
  if (typeof vm.exports[kind] !== 'function') throw Error('Missing Wasm entry point ' + kind);
  const region =
    kind === 'instantiate' || kind === 'execute' ? vm[kind](env, info, msg) : vm[kind](env, msg);
  const result = parse(region.str);
  if ('error' in result) throw Error(result.error);
  return { value: result.ok, dict: storage.dict };
}

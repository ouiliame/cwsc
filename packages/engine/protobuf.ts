import {
  bytes,
  encodeBytes,
  Failure,
  integer,
  num,
  requireValue,
  str,
} from './value';

function varint(n: bigint) {
  const result: number[] = [];
  while (n >= 128n) {
    result.push(Number(n & 127n) | 128);
    n >>= 7n;
  }
  result.push(Number(n));
  return result;
}

function join(parts: Uint8Array[]) {
  const result = new Uint8Array(parts.reduce((n, b) => n + b.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return encodeBytes(result);
}

export function protobuf(method: string, a: any, b: any) {
  if (method === 'join') {
    requireValue(Array.isArray(a), 'Expected binary list');
    return join(a.map((data: unknown) => bytes(str(data))));
  }
  const tag = num(a).raw;
  if (method === 'uint64')
    return encodeBytes(
      Uint8Array.from([...varint(tag * 8n), ...varint(integer(b, 'U64').raw)])
    );
  if (method === 'text' || method === 'bytes') {
    const payload =
      method === 'text' ? new TextEncoder().encode(str(b)) : bytes(str(b));
    return join([
      Uint8Array.from([
        ...varint(tag * 8n + 2n),
        ...varint(BigInt(payload.length)),
      ]),
      payload,
    ]);
  }

  const data = bytes(str(b));
  let pos = 0;
  function read() {
    let result = 0n;
    for (let shift = 0n; shift < 64n; shift += 7n) {
      requireValue(pos < data.length, 'Truncated protobuf');
      const n = data[pos++];
      result |= BigInt(n & 127) << shift;
      if (n < 128) {
        requireValue(result < 1n << 64n, 'Varint overflow');
        return result;
      }
    }
    throw new Failure('Invalid varint');
  }
  let result;
  while (pos < data.length) {
    const key = read();
    requireValue(key >= 8n && key < 1n << 32n, 'Invalid protobuf key');
    const wire = key & 7n;
    const wanted = key >> 3n === tag;
    if (wanted)
      requireValue(
        wire === (method === 'read_text' ? 2n : 0n),
        'Wrong wire type'
      );
    if (wire === 0n) {
      const value = read();
      if (wanted) result = integer(String(value), 'U64');
      continue;
    }
    const length =
      wire === 2n ? Number(read()) : wire === 1n ? 8 : wire === 5n ? 4 : -1;
    requireValue(
      length >= 0 && length <= data.length - pos,
      'Invalid protobuf field length'
    );
    if (wanted) {
      try {
        result = new TextDecoder('utf-8', {
          fatal: true,
          ignoreBOM: true,
        }).decode(data.subarray(pos, pos + length));
      } catch {
        throw new Failure('Invalid UTF-8');
      }
    }
    pos += length;
  }
  requireValue(result !== undefined, 'Missing protobuf field');
  return result;
}

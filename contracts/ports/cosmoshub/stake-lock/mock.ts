// Local mock only. Require the protobuf signer to match the sending instance.
export function stargate(sender: string, type: string, data: string) {
  return (
    type === '/gaia.liquid.v1beta1.MsgDisableTokenizeShares' &&
    sender === 'contract0' &&
    data === btoa('\x0a\x09contract0')
  );
}

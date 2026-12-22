import { Chain as Interpreter } from '../../../../packages/engine';
export { inspect } from '../../../../packages/engine';

// Fixed local fixtures, including one pre-existing allowance for Bob.
const pair = '\x0a\x09contract0\x12\x03bob';
const basic = '/cosmos.feegrant.v1beta1.BasicAllowance';
const limit = '\x0a\x0b\x0a\x05uxion\x12\x0225';
const field = (tag: number, s: string) =>
  String.fromCharCode(tag, s.length) + s;
const grant = pair + field(26, field(10, basic) + field(18, limit));
const send = pair + field(26, field(10, 'uaaa') + field(18, '250'));

export class Chain extends Interpreter {
  constructor() {
    super(
      {},
      {
        customQuery(input) {
          const { grants, existing, format } = input as Record<
            string,
            Record<string, unknown>
          >;
          if (grants?.granter === 'alice' && grants.grantee === 'bob') {
            return {
              authorization:
                grants.msg_type_url === '/send'
                  ? { type_url: '/demo', value: 'AQ==' }
                  : null,
            };
          }
          if (existing?.granter === 'contract0' && existing.grantee === 'bob')
            return { found: true };
          if (format?.grantee === 'bob' && format.expiration == null) {
            const allowance = format.allowance as {
              type_url: string;
              value: string;
            };
            if (allowance.type_url === basic && allowance.value === btoa(limit))
              return allowance;
          }
          throw Error('No mock response for this treasury request');
        },
        stargate(sender, route, bytes) {
          if (sender !== 'contract0') return false;
          switch (route) {
            case '/cosmos.feegrant.v1beta1.MsgRevokeAllowance':
              return bytes === btoa(pair);
            case '/cosmos.feegrant.v1beta1.MsgGrantAllowance':
              return bytes === btoa(grant);
            case '/xion.v1.MsgSend':
              return bytes === btoa(send);
            default:
              return false;
          }
        },
      },
    );
  }
}

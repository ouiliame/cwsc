// Read balances after the interpreter commits or rolls back a transaction.
// Report the observed amounts even when the message failed.
export function withBalances(session, host, accounts) {
  return {
    initial: session.initial,
    run(id, sender, args, funds) {
      const before = accounts.map(([address, denom]) => host.balance(address, denom));
      const tx = session.run(id, sender, args, funds);
      if (!id.startsWith('exec/')) return tx;
      const changes = accounts.map(
        ([address, denom], i) =>
          address + ' · ' + denom + '  ' + before[i] + ' → ' + host.balance(address, denom),
      );
      return { ...tx, result: [tx.result, '', 'Mock bank balances', ...changes].join('\n') };
    },
  };
}

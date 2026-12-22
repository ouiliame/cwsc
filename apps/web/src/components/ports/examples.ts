// The first action must succeed on a fresh instance. Browser tests run this
// action against the same CWFiddle host and inputs as the published page.
export const examples: Record<string, [string, string]> = {
  'sg721-base': ['exec/transfer_nft', 'Alice approved Bob to transfer token 1. Send the transfer as Bob, then query owner_of to check that admin owns it. The example uses a test collection.'],
  prediction: ['exec/bet_bear', 'Alice picked a price increase. Bob can take the other side. Advance the clock once and run genesis_lock_round as admin. Advance again and run execute_round as admin. The pending_claims query shows Alice’s payout.'],
  treasury: ['exec/accept_admin', 'Alice nominated Bob. Accept as Bob, then try revoke_allowance. The local service checks the message but keeps a fixed permission record.'],
  swaprouter: ['exec/swap', 'Bob trades 40 uosmo for 20 uatom in local pools. The router starts with 80 uatom. Bob has only 10 uosmo left, so choose Alice for the next trade. Raise min_output_amount to 21 to see the pool reject it.'],
  'interchain-balance': ['query/balance', 'Registration 1 reads a fixed balance of 8,278,104 uosmo from the local service. Change query_id to 2 to request an unknown registration.'],
  tickets: ['exec/burn_tickets', 'Alice paid 20 ubbb for a ticket. Redeeming it returns her payment. The local token service holds the returned units and reports zero supply.'],
  'send-to-burn-address': ['exec/send_to_burn_account', 'The local treasury supplies a rate and caps. After the transfer, query received to find 80 uaaa and 11 ubbb at the destination.'],
  'terraswap-router': ['exec/execute_swap_operations', 'Two simulated pools each charge one unit. Trading 12 uaaa pays Bob 10 uatom. Raise minimum_receive to 11 to reverse the next trade.'],
  'atomic-order': ['exec/swap_spot', 'The mock exchange supplies a fixed order fill and skips settlement. The contract starts with 8 INJ to pay Alice. Restart before repeating the trade.'],
  'fee-collector': ['exec/update_ownership', 'Alice can nominate Bob. To accept, choose Bob and replace the input with the JSON string "accept_ownership". The ownership query shows the new owner.'],
  storage: ['exec/save_data', 'Save five bytes in epoch 4, then read query_data. Run mock/finalize_epoch_4 and repeat the query to see the change in the simulated checkpoint.'],
  participation: ['exec/claim', 'The example uses voting power at an earlier block to decide who can claim a participation token. Alice qualifies once. The local token factory checks the request without issuing tokens.'],
  'stake-lock': ['exec/disable_tokenization', 'A staking account can ask Gaia to prevent its shares from becoming transferable tokens. The local service checks the encoded request. The requested query shows whether the contract sent it.'],
  stakedrop: ['exec/schedule', 'A stakedrop distributes tokens to stakers over a range of blocks. The local service accepts one schedule for 800 units. Query last_end to check block 13080.'],
  'platform-send': ['exec/forward', 'A platform transfer routes a payment through XION’s fee service. The local service checks the request for 250 units. It charges no fee and leaves Bob’s balance unchanged.'],
  'ticket-denom': ['exec/register', 'A token denomination identifies a kind of token. The local factory derives the name for a ticket from its creator. Register it once, then query denomination.'],
  'market-rules': ['query/check_value', 'The simulated market requires orders worth at least 1 USDT. At a quantity of 2, reducing the price from 0.5 to 0.49 puts the order below the minimum.'],
  'transfer-limit': ['mock/block_before_send', 'A blocking hook lets the token factory reject a transfer. The simulated bank checks a transfer of 10 units. Increase the amount to 11 to exceed the limit.'],
  checkpoint: ['query/status', 'A checkpoint marks the last block that the simulated service considers final. Compare heights 30 and 31 to locate the boundary.'],
};
export const companion: Record<string, string> = {
  juno: 'participation', cosmoshub: 'stake-lock', chihuahua: 'stakedrop', xion: 'platform-send',
  terra: 'ticket-denom', injective: 'market-rules', mantra: 'transfer-limit', babylon: 'checkpoint',
};

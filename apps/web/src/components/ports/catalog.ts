import excerpts from '@/content/ports/_excerpts.json';
import { github, href } from '@/utils/site';
import { chains } from '../chains/survey';

// Freeze the December 22 release checks independently of the eight survey
// files. A new CLI profile or a new port needs its own recorded result.
const matched = ['osmosis','neutron','terra','juno','mantra','coreum','provenance','chihuahua','terra-classic'];
const allChecked = [
  ...matched,'sei','stargaze','archway','babylon','xion','nibiru','persistence','thorchain',
  'migaloo','axelar','oraichain','kujira','cosmoshub','union',
];
const releaseProfiles: Record<keyof typeof excerpts, string[]> = {
  'dao-dao': allChecked,
  anchor: ['terra','terra-classic'],
  credit: matched,
  'amm/terraswap': allChecked,
  'amm/astroport': allChecked,
  'classics/cw3': allChecked,
  'classics/cw4': allChecked,
  'classics/cw20-stake': allChecked,
  'classics/hub': allChecked,
  'classics/market': allChecked,
  'classics/names': allChecked,
  'classics/mirror': allChecked,
  'classics/lottery': allChecked,
  'classics/stream': allChecked,
  'osmosis/swaprouter': ['osmosis'],
  'neutron/interchain-balance': ['neutron'],
  'terra-classic/send-to-burn-address': ['terra-classic'],
  'coreum/tickets': ['coreum'],
  'cosmoshub/sg721-base': ['cosmoshub'],
  'chihuahua/prediction': ['chihuahua'],
  'xion/treasury': ['xion'],
  'injective/atomic-order': [], // Separate historical application, outside the survey.
  'mantra/fee-collector': ['mantra'],
  'terra/terraswap-router': ['terra'],
  'babylon/storage': ['babylon'],
};

type Entry = {
  title: string;
  description: string;
  concept: string[];
  coverage: string;
  limits: string;
  tests: string;
  test?: string;
  credit: string;
  license: string;
  scenarios?: string[];
  chains?: string[];
};
const entries: Record<keyof typeof excerpts, Entry> = {
  'dao-dao': {
    title: 'DAO DAO voting',
    description: 'A decentralized autonomous organization (DAO) lets members vote on actions a shared account can take. In this DAO, changing the membership affects future votes. A vote already in progress keeps its original voters.',
    concept: ['voter address', 'proposal opening height', 'voting power lookup', 'rejection at zero power'],
    coverage: 'The core can create a group and accept actions from a single proposal module. Members can propose changes and vote with the weight they held when each proposal opened.',
    limits: 'The Rust lookup includes delegated votes. This port uses each member’s own weight. It omits deposits, vetoes and replacement of proposal modules. The storage layout differs, so an existing DAO cannot migrate to these contracts.',
    tests: 'Seventeen shared tests compare the original DAO, a version with three generated contracts and the original CW4 group, and a version with all four contracts generated. An eighteenth test checks configurations that only the port rejects.',
    test: 'tests/comparison.rs',
    credit: 'DAO DAO v2.7.1 credits ekez for the core and single-choice module and Callum Anderson for CW4 voting. Ethan Frey wrote the original cw4-group 1.1.2.',
    license: 'BSD-3-Clause for DAO DAO and Apache-2.0 for cw4-group', chains: ['juno','osmosis'],
  },
  anchor: {
    title: 'Anchor lending market',
    description: 'Depositors receive tokens representing a share of the lending market. Borrowers pledge assets as collateral. If the price falls far enough, a bidder can repay part of a loan in exchange for collateral.',
    concept: ['empty token supply', 'liabilities', 'reserves', 'exchange rate'],
    coverage: 'The market and five related contracts handle deposits, interest and collateral sales. In the loan replay the market credits the borrower only for the payment left after the fee.',
    limits: 'The market handles one loan currency and uses narrower decimals than the original. The price comes from a test account. The separate liquidation queue and reward claims are outside the port.',
    tests: 'The original six suites passed 45 tests. Eight paired tests compare selected behavior, including a one-unit refund. Three additional tests run generated contracts together.',
    credit: 'Anchor Protocol, 2021. The original manifests credit Terraform Labs, PTE.',
    license: 'Apache-2.0 in the repository and MIT in the six manifests', scenarios: ['anchor','anchor-bid'], chains: ['terra-classic'],
  },
  credit: {
    title: 'Mars Red Bank and Credit Manager',
    description: 'Red Bank tracks a borrower’s debt in shares so that interest can change the amount owed. The price of the collateral determines when another account can repay debt and take part of the collateral.',
    concept: ['payment above debt', 'repayment amount', 'refund to sender'],
    coverage: 'The simulation follows a loan through a price change. When Bob pays more than the bank accepts, the bank sends the excess back. The credit manager can lend and borrow through a single account.',
    limits: 'The bank supports up to 16 markets and counts every deposit as collateral. The manager acts as a wallet. It omits account tokens and pooled debt accounting.',
    tests: 'The original Mars suites passed 469 tests. Ten adapted cases ran on the port, with two further comparisons against both banks. Six native tests ran against the generated contracts.',
    test: 'tests/credit.rs', credit: 'Mars Protocol 2.1.0. The linked fork preserves the original revision. The notice lists the workspace authors.',
    license: 'GPL-3.0-or-later', scenarios: ['mars-credit'], chains: ['osmosis'],
  },
  'amm/terraswap': {
    title: 'TerraSwap liquidity pools',
    description: 'A liquidity pool holds two assets that traders can exchange. A router can use the output of one pool as the payment to a second pool, so the trader only needs to specify the route once.',
    concept: ['optional deadline', 'block time comparison', 'expiration error'],
    coverage: 'The factory registers pools and a share token records deposits. A route with an offer of 1,000 pays 992. A minimum of 993 reverses both trades.',
    limits: 'The pair accepts two assets with at most 18 decimal places. The token omits expiring allowances and supply caps. The router comes from the separate TerraSwap router port.',
    tests: 'Seventeen cases ran against each implementation. Six more tests brought the total to 40, including comparisons of payouts and rollback.',
    test: 'tests/stack.rs', credit: 'Terraform Labs, PTE. and DELIGHT LABS. The adaptation also uses the CWScript example credited to William Chen.',
    license: 'MIT for the factory, pair and token. Apache-2.0 for the router', scenarios: ['terraswap-route'], chains: ['terra'],
  },
  'amm/astroport': {
    title: 'Astroport liquidity pools and staking',
    description: 'A trader can route a swap through pools with different pricing rules. The first pool prices the trade from the product of its reserves. The second uses a curve designed for assets with similar prices.',
    concept: ['gross payout', 'spread', 'commission', 'net payout'],
    coverage: 'The route turns 10,000 units into 9,871 in the first pool and 9,867 in the second. The staking example distributes rewards to depositors who lock their pool shares.',
    limits: 'The stable pool uses fixed amplification and two assets with six decimal places. The local reward bank replaces vesting. The share token implements only the operations the pools use.',
    tests: 'Twelve cases ran against each implementation and five additional tests passed. Stable pool comparisons cover 15 calculations of the pricing invariant and 60 reserve calculations.',
    test: 'tests/compare.rs', credit: 'Astroport. The source guide identifies the versions of the individual contracts.',
    license: 'GPL-3.0-only with Apache-2.0 message types', scenarios: ['astroport-route','astroport-rewards'], chains: ['terra'],
  },
  'classics/cw3': {
    title: 'CW3 multisig payments',
    description: 'A multisig account needs several votes to approve a payment. The bank can still reject an approved payment if the account has too few coins.',
    concept: ['proposal status check', 'execution record', 'message dispatch'],
    coverage: 'The group approves a payment of 15 coins while it holds 12. After a deposit, Carol retries the payment using the existing approval.',
    limits: 'The contract uses a fixed vote count and a configured voting period. It omits percentage and quorum rules.',
    tests: 'Adapted execution and close tests cover duplicate votes, failed payments and expiration. Eight tests passed in the pinned upstream package.',
    credit: 'Ethan Frey, cw3-fixed-multisig 1.1.2.', license: 'Apache-2.0', scenarios: ['fixed-multisig'],
  },
  'classics/cw4': {
    title: 'CW4 group membership',
    description: 'A group contract keeps a list of members and their voting weights. Other contracts can subscribe to a message called a hook that reports changes to the list.',
    concept: ['membership changes', 'subscriber lookup', 'notification messages'],
    coverage: 'An administrator changes the group. A subscriber that rejects the notification causes the membership change to roll back.',
    limits: 'This contract extends the DAO DAO port’s group implementation. Its storage and events differ from the original. WeightLog is a local subscriber.',
    tests: 'The port adapts the upstream hook test and checks historical weights and failed notifications. The upstream package passed 11 tests.',
    credit: 'Ethan Frey, cw4-group 1.1.2.', license: 'Apache-2.0', scenarios: ['group-hooks'],
  },
  'classics/cw20-stake': {
    title: 'CW20 staking shares',
    description: 'Staking locks tokens in a pool. Each depositor owns shares, so a reward can increase the value of every share without changing anyone’s share count.',
    concept: ['account shares', 'total shares', 'empty supply', 'proportional value'],
    coverage: 'Bob redeems 25 of 150 shares for 65 of the pool’s 390 tokens. The contract also records earlier balances and rejects calls from the wrong token.',
    limits: 'Withdrawals are immediate. The contract omits administrative changes, delayed claims and hooks.',
    tests: 'The comparison covers stake pricing and compounding. The original package passed one test.',
    credit: 'Ben2x4, DAO DAO cw20-stake 2.7.1.', license: 'BSD-3-Clause', scenarios: ['staking-shares'],
  },
  'classics/hub': {
    title: 'Eris liquid staking receipts',
    description: 'The hub issues transferable receipts for deposited coins. A later holder can return those receipts and withdraw the corresponding coins after a waiting period.',
    concept: ['initial exchange rate', 'bonded amount', 'proportional share issue'],
    coverage: 'The first depositor transfers 40,000 receipts. The new holder can request withdrawal, but the hub rejects a claim before the waiting period ends.',
    limits: 'Donations stand in for validator rewards. Each recipient can have one pending claim. The hub omits actual delegation and batch processing.',
    tests: 'The comparison checks receipt amounts against the original bonding math. Two original tests passed.',
    test: 'tests/bonding.rs', credit: 'Eris Protocol developers, staking hub 1.8.0.', license: 'GPL-3.0-or-later', scenarios: ['liquid-hub'], chains: ['terra'],
  },
  'classics/market': {
    title: 'NFT marketplace escrow',
    description: 'Escrow lets a marketplace hold a unique token, or NFT, until the buyer pays. A successful purchase sends the token to the buyer and the proceeds to the seller in the same transaction.',
    concept: ['owner lookup', 'sender check', 'bank transfer'],
    coverage: 'With a price of 1,000 and a 2% fee, the seller receives 980. A seller can also cancel a listing and recover the token.',
    limits: 'The example uses a local collection with one token. The port applies stricter payment and fee checks.',
    tests: 'Adapted tests check listing, purchase and fee withdrawal. Five tests passed in the upstream package.',
    credit: 'Giancarlos Salas, cw-dsp-nft-market.', license: 'MIT with an additional Apache notice', scenarios: ['nft-escrow'],
  },
  'classics/names': {
    title: 'ICNS address records',
    description: 'A name resolver looks up a blockchain address by name. When several names point to one address, the primary name determines which one a reverse lookup returns.',
    concept: ['address lookup', 'empty fallback', 'name response'],
    coverage: 'Removing the primary name fails while another name still points to the address. The administrator can choose a replacement first.',
    limits: 'A local directory supplies the administrator. The port omits signature checks and ownership proofs. Replacing a record requires removing it first.',
    tests: 'The comparison sends the same JSON queries to both implementations. Nine tests passed in the original package.',
    credit: 'mattverse and Supanat Potiwarakorn, icns-resolver.', license: 'Apache-2.0', scenarios: ['name-resolver'],
  },
  'classics/mirror': {
    title: 'Mirror synthetic token issuance',
    description: 'A synthetic token represents an asset without transferring the asset itself. The mint limits how many tokens a borrower can issue against a deposit.',
    concept: ['collateral ratio', 'token amount', 'zero amount rejection'],
    coverage: 'A deposit of 1,000,000 supports 666,666 tokens at a collateral ratio of 1.5. The borrower can repay the debt and withdraw the deposit.',
    limits: 'The simulation fixes both prices at one and charges no exit fee. It omits short sales and liquidation.',
    tests: 'The replay checks the rejected ratio of 1.4 and the resulting debt at 1.5. One original test passed.',
    credit: 'Terraform Labs, PTE., mirror-mint 2.2.0.', license: 'Apache-2.0', scenarios: ['mirror-mint'], chains: ['terra-classic'],
  },
  'classics/lottery': {
    title: 'LoTerra ticket registration',
    description: 'A buyer can register a ticket for someone else. The contract records the recipient as the player and checks the buyer’s payment against the number of entries.',
    concept: ['registration deadline', 'optional recipient', 'sender fallback'],
    coverage: 'A gift purchased at the closing second succeeds. A later purchase fails, and a player cannot collect a prize twice.',
    limits: 'The example covers one draw. A local referee chooses a sold ticket. The port omits random selection and prize ranks.',
    tests: 'The comparison checks registration, payment and duplicate collection. Eight tests passed in the original package.',
    credit: '0xantman, LoTerra 2.0.0.', license: 'Apache-2.0 option', scenarios: ['lottery-tickets'], chains: ['terra-classic'],
  },
  'classics/stream': {
    title: 'Linear payment streams',
    description: 'A payment stream releases a deposit over time. The recipient can withdraw only the amount earned so far, less any earlier withdrawals.',
    concept: ['block time', 'optional amount', 'payment message'],
    coverage: 'After one day, a seven-day stream of 100,000,000 units has released 14,285,714. The final withdrawal collects the rounding remainder.',
    limits: 'The stream uses native coins and cannot be canceled. It omits staking and schedules with changing rates.',
    tests: 'The port exercises excessive requests and repeated withdrawals at the same time. Six tests passed in the original package.',
    credit: 'Jake Hartnell, ekez and blue-note, DAO DAO cw-vesting 2.7.1.', license: 'BSD-3-Clause', scenarios: ['linear-stream'],
  },
  'osmosis/swaprouter': {
    title: 'Osmosis swap router',
    description: 'The router sends a trade through a sequence of pools. A minimum payout lets the caller reject a trade that would return too few tokens.',
    concept: ['owner authorization', 'address validation', 'owner update', 'action attribute'],
    coverage: 'The owner can save a route. A trader can supply another route or use a minimum based on average prices over time.',
    limits: 'The port rejects empty routes and uses fresh storage. A Rust adapter translates its queries. The browser substitutes fixed-rate pools for the network pool manager.',
    tests: 'Both original unit tests passed on each implementation. The 19 comparison cases include checks of trader and pool balances after a rejected trade.',
    test: 'tests/router.rs', credit: 'Sunny Aggarwal. Copyright 2021 Osmosis Foundation Ltd.', license: 'Apache-2.0',
  },
  'neutron/interchain-balance': {
    title: 'Neutron interchain balance query',
    description: 'An interchain query asks Neutron to track an account on another blockchain. The contract saves a registration ID so it can retrieve new balances without contacting the other chain on every read.',
    concept: ['connection ID', 'tracked denominations', 'update interval', 'registration message'],
    coverage: 'The contract registers one or more denominations and checks the returned bank keys against the registration. A callback records the local block height.',
    limits: 'The release needs a Rust adapter for the network query service. The browser reads a fixed local response. Other kinds of interchain queries are outside this port.',
    tests: 'Both upstream balance tests passed. Three local tests compare registration bytes and JSON, reject mismatched IDs or keys and check the delivery monitor.',
    test: 'tests/balance.rs', credit: 'pr0n00gler, neutron-sdk. Copyright Neutron.', license: 'Apache-2.0',
  },
  'terra-classic/send-to-burn-address': {
    title: 'Terra Classic burn account transfers',
    description: 'This historical contract sends its balances to a fixed address. It asks the treasury how much to deduct from each denomination before constructing the transfer.',
    concept: ['contract balances', 'tax deduction', 'fixed recipient', 'bank transfer'],
    coverage: 'Anyone can request a transfer. The treasury supplies a rate and a cap for each denomination.',
    limits: 'The port rejects arithmetic overflow. The simulated rate and caps illustrate the historical calculation and say nothing about current tax policy.',
    tests: 'The original package had no tests. Three new tests cover the sender and a preview query, including an empty balance and deductions above and below the cap.',
    test: 'tests/sender.rs', credit: 'Yun Yeo. The notice also credits Jehan Tremback, Confio UO and Simon Warta.', license: 'Apache-2.0',
  },
  'coreum/tickets': {
    title: 'Coreum.fun ticket tokens',
    description: 'The contract issues a token for each ticket sold. Once the owner opens redemption, a holder can return the token and recover the ticket price.',
    concept: ['buyer balance', 'token precision', 'ticket limit', 'rejection above limit'],
    coverage: 'Purchases enforce the available supply and the limit per holder. The redemption message requests a token burn and sends a refund.',
    limits: 'The port reads bank balances. It leaves out staking, winner selection and rewards. The browser keeps returned units in a mock contract.',
    tests: 'Ten adapted ticket cases and two additional tests passed. The harness compares encoded messages and refunds. Its simulated supply returned to zero after 500 buyers redeemed tickets.',
    test: 'tests/tickets.rs', credit: 'Copyright 2025 wanesurf, Coreum.fun.', license: 'Apache-2.0',
  },
  'cosmoshub/sg721-base': {
    title: 'Stargaze SG721 collection',
    description: 'An SG721 collection records the owner of each unique token. An owner can approve another account to transfer a token. That permission ends when ownership changes.',
    concept: ['royalty share', 'maximum share', 'invalid royalty error'],
    coverage: 'The example checks ownership and approvals alongside collection details and royalties. The release adapter validates the creator and URLs.',
    limits: 'The port changes storage and the version identifier. It cannot migrate an existing collection. The editor uses empty arguments for the freeze operation.',
    tests: 'Thirteen upstream tests and an added JSON case ran against each implementation. The suite includes payout helpers and another collection. The added case checks approvals and rollback when a receiver rejects a transfer.',
    test: 'parity.rs', credit: 'Shane Vitarana, Stargaze Launchpad 3.16.0. Copyright 2022 Public Awesome LLC.', license: 'Apache-2.0', chains: ['cosmoshub','stargaze'],
  },
  'chihuahua/prediction': {
    title: 'Chihuahua prediction contract',
    description: 'Participants choose whether an operator’s next price will be higher or lower. The contract closes entries before it compares prices and pays the winning side.',
    concept: ['zero price rejection', 'publication time', 'maximum age'],
    coverage: 'The example accepts entries on both sides. The operator can lock the round and report a settlement price. The contract prevents a second payout.',
    limits: 'The port uses its own storage and events. It has no external price feed. The clock and balances belong to the simulation.',
    tests: 'The same 13 upstream tests passed on each implementation. The bridge maps typed errors and uses the original Rust types to encode requests and decode responses.',
    test: 'test.ts', credit: 'ChihuahuaChain, HUAHUA Prediction.', license: 'Apache-2.0',
  },
  'xion/treasury': {
    title: 'XION treasury fee allowances',
    description: 'A treasury can cover transaction fees for another account. A proposed administrator must accept the role before gaining permission to revoke an allowance.',
    concept: ['pending administrator', 'sender authorization', 'role transfer', 'acceptance event'],
    coverage: 'The native comparison covers six allowance formats, with and without expiration, and checks initial issuance and replacement.',
    limits: 'The release adapter checks URLs and metadata. The browser skips those checks and keeps a fixed permission record after revocation. The port adds a paginated configuration query.',
    tests: 'The pinned package had no upstream tests. The comparison matched 120 trace rows after accounting for the 2.x Any and 1.5 Stargate wrappers. It compared the encoded message bytes.',
    test: 'parity.rs', credit: 'Copyright 2026 Burnt Labs.', license: 'MIT',
  },
  'injective/atomic-order': {
    title: 'Injective atomic spot order',
    description: 'A spot order exchanges one asset for another. The contract sends an order to the exchange and uses its reply to calculate the buyer’s payout and refund.',
    concept: ['minimum deposit', 'empty payment rejection', 'underpayment rejection'],
    coverage: 'The port handles one market. The local fill gives Alice 8 INJ and a refund of 964 USDT. A separate offline check covers the historical v1.20.3 application.',
    limits: 'Keep this example local. The original counts the first coin without checking its denomination. The mock supplies a fixed address and fill, and skips exchange settlement. The port requires a 20-byte address and reply data in the 1.5 format.',
    tests: 'Both upstream tests ran against both implementations. A further comparison checks the custom message JSON and reply ID. The bridge passes the original reply bytes through the 1.5 data field.',
    credit: 'Markus Waas, atomic-order-example 0.2.0. The notice credits Injective Labs.', license: 'Apache-2.0',
  },
  'mantra/fee-collector': {
    title: 'MANTRA fee collector ownership',
    description: 'The owner of the fee collector can nominate another account. Ownership changes only when the nominated account accepts before the nomination expires.',
    concept: ['ownership query', 'stored ownership record'],
    coverage: 'The contract handles nominations and acceptance. The owner can also give up the role. The ownership query returns the pending change alongside the current owner.',
    limits: 'The original migration message has no valid JSON variant. The port accepts an empty object and returns an error after checking the stored version. Neither implementation completes a migration.',
    tests: 'The original ownership transfer case ran on each implementation. Additional cases cover expiration, renunciation and rejected payments.',
    credit: 'Javier C, fee-collector 1.0.0. White Whale and MANTRA Chain notices accompany the license.', license: 'MPL-2.0',
  },
  'terra/terraswap-router': {
    title: 'TerraSwap router',
    description: 'The router measures how much the recipient gained across several swaps. Comparing the final balance with the starting balance prevents earlier deposits from counting toward the promised payout.',
    concept: ['recipient balance', 'balance increase', 'minimum payout', 'shortfall error'],
    coverage: 'The router checks routes, calculates quotes in both directions and enforces deadlines. A failed payout check reverses all the swaps in that transaction.',
    limits: 'The port stores a validated address under a different key and rejects migration from the original layout. Its browser pools charge one unit per swap.',
    tests: 'All nine original router tests ran on both versions. With the original pools and an intermediate CW20 token, both routers paid 992 for 1,000 offered. A minimum of 993 restored the earlier balances.',
    test: 'tests/transactions.rs', credit: 'Terraform Labs, PTE. and DELIGHT LABS.', license: 'Apache-2.0 with MIT dependencies',
  },
  'babylon/storage': {
    title: 'Babylon timestamped storage',
    description: 'A timestamped record associates a piece of data with the latest Bitcoin block known to Babylon. The contract can later check whether the period in which it saved the record has reached finality.',
    concept: ['hex decoding', 'digest', 'duplicate rejection', 'Bitcoin block lookup', 'epoch lookup'],
    coverage: 'The contract stores bytes by their digest, a short identifier computed from the data. It also records the current epoch, a numbered period on Babylon.',
    limits: 'The simulation supplies Bitcoin block information and a local finality response. It runs no Bitcoin or Babylon nodes.',
    tests: 'The original unit test module was empty. A comparison based on Babylon’s integration test checks stored bytes, five attributes and the query response through finalization. It also checks malformed and duplicate data.',
    credit: 'Konrad Staniec and Mauro Lacy, storage-contract 0.2.0.', license: 'Apache-2.0',
  },
};

export const ports = (Object.keys(entries) as Array<keyof typeof entries>).map(dir => {
  const item = entries[dir];
  const slug = dir.split('/').pop()!;
  const source = github + '/tree/HEAD/contracts/ports/' + dir;
  const test = item.test ?? (dir.startsWith('classics/') ? '../tests/compare.rs' : 'tests/compare.rs');
  const related = item.chains ?? (dir.startsWith('classics/') ? [] : [dir.split('/')[0]]);
  if (related.some(key => !chains.some(row => row.slug === key))) throw Error('Unknown chain for ' + dir);
  const profiles = releaseProfiles[dir].map(key => {
    const row = chains.find(c => c.slug === key);
    if (!row?.version) throw Error('Unknown checker for ' + dir + ' on ' + key);
    return row;
  });
  const group = slug === 'dao-dao' ? 'dao' : dir.startsWith('classics/') ? 'examples' :
    item.scenarios ? 'markets' : 'chains';
  return {
    ...item, slug, group, dir, source, sample: excerpts[dir], related, profiles,
    testUrl: new URL(test, source.replace('/tree/', '/blob/') + '/').href,
    url: href('ports/' + slug + '/'),
  };
});
export type Port = typeof ports[number];

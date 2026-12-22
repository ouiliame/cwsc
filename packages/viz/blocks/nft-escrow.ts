import type { Bundle, Engine } from '../index';
import { balance, checked, choose, fmt, picture, query, range, setup, type Panel } from './experiment';
import {
  accent,
  beam,
  belt,
  coin,
  contract,
  gate,
  ink,
  label,
  lattice,
  layers,
  legend,
  path,
  place,
  project,
  repeat,
  shipment,
  slab,
  tray,
  wire,
  type Point,
} from './grid';

// One upright certificate with a perforated stub and a square seal.
function certificate(scale = 1) {
  return (
    '<g transform="scale(' +
    scale +
    ') skewY(-30)">' +
    path('M-20,0V-52H20V0Z', '#502300', '#ff7700') +
    path('M-16,-4V-48H16V-4ZM-12,-42H9M-12,-37H3M-12,-32H11M-12,-27H6', '#502300') +
    path('M-20,-20H20', '#502300', 'none', 'stroke-dasharray="2 2"') +
    path('M2,-16h10v10H2Z', '#502300', '#fff') +
    '</g>'
  );
}
function cabinet(full: boolean) {
  const pillar = (x: number, y: number) => place(...project(x, y), slab(6, 70, 24, 'white'));
  return (
    contract(54, 15) +
    pillar(-22, -22) +
    pillar(-22, 22) +
    pillar(22, -22) +
    slab(36, 5, 24, 'dark') +
    (full ? place(-6, -43, certificate(0.84)) : '') +
    pillar(22, 22) +
    slab(55, 6, 94) +
    slab(41, 4, 100, 'white') +
    beam(13, 42, 4, 104, 'hot')
  );
}
const holder = (full: boolean) => tray(34) + (full ? place(0, -6, certificate(0.82)) : '');
const market = 'contract1',
  seller = 'owner',
  buyer = 'buyer',
  unit = 'earth';
const names: Record<string, string> = {
  contract1: 'Escrow',
  owner: 'Seller',
  buyer: 'Buyer',
};
export function nftEscrow(chain: Engine, bundle: Bundle): Record<string, Panel> {
  const start = setup(chain, bundle, 2);
  const offers = () => query(chain, market, { all_offers: {} }).offers;
  function list() {
    chain.restore(start);
    checked(chain.execute(seller, 'contract0', bundle.scenario.steps[2].msg!, []));
    return offers()[0];
  }
  const offer = list(),
    price = Number(offer.list_price.amount);
  const buy = (who: string, bid: number) =>
    chain.execute(who, market, { buy: { offering_id: offer.id } }, [{ denom: unit, amount: String(bid) }]);
  const account = (who: string) => balance(chain, who, unit);
  function record() {
    const owner = query(chain, 'contract0', {
      owner_of: { token_id: offer.token_id },
    });
    const open = offers().length > 0;
    return {
      owner,
      open,
      rows: [
        ['Certificate ' + offer.token_id, names[owner]],
        ['Listing', open ? 'Open' : 'Removed'],
        ['Seller (earth)', account(seller)],
        ['Buyer (earth)', account(buyer)],
        ['Fees (earth)', account(market)],
      ] as (string | number)[][],
    };
  }
  const sale = 'Certificate sale through escrow',
    custody = 'NFT custody and listing status',
    fee = 'Purchase price and marketplace fee',
    cancel = 'Seller withdrawal';
  const bid = range('Buyer sends', 400, account(buyer), price, 1, unit);
  return {
    'nft-sale': {
      title: sale,
      controls: { bid },
      run({ bid }) {
        list();
        const initial = account(seller),
          tx = buy(buyer, bid),
          net = account(seller) - initial;
        const { owner, rows } = record();
        const left: Point[] = [
            [65, 186],
            [240, 150],
          ],
          right: Point[] = [
            [240, 150],
            [415, 186],
          ];
        const pay: Point[] = [
          [415, 186],
          [320, 241],
          [160, 241],
          [65, 186],
        ];
        return picture(
          sale,
          296,
          tx.ok
            ? 'The buyer gets certificate ' +
                offer.token_id +
                '. The seller receives ' +
                fmt(net) +
                ' earth and the market keeps ' +
                fmt(account(market)) +
                '.'
            : 'The bid falls below ' +
                fmt(price) +
                ' earth. The market keeps the certificate and the buyer keeps the payment.',
          lattice(28, 88, 15, 18) +
            belt(left) +
            belt(right) +
            belt(pay) +
            place(65, 186, holder(false)) +
            place(415, 186, holder(owner === buyer)) +
            place(240, 150, cabinet(owner === market)) +
            legend(70, 61, 'Seller', '+' + fmt(net) + ' earth') +
            legend(410, 61, 'Buyer', tx.ok ? 'NFT ' + offer.token_id : 'Bid rejected') +
            legend(240, 201, 'Escrow', 'Fee ' + fmt(account(market)), ink) +
            label(240, 276, fmt(bid) + ' earth', accent, 14) +
            shipment(left, 0, 0.28, certificate(0.6)) +
            shipment(tx.ok ? pay.slice(0, 3) : [pay[0], pay[1], pay[0]], 0.28, 0.68, coin(12, 'white')) +
            (tx.ok
              ? shipment(right, 0.68, 1, certificate(0.6)) +
                shipment(pay.slice(2), 0.68, 1, coin(12, 'white'))
              : ''),
          [...rows, ['Bid (earth)', bid], ['Seller proceeds', net], ['Purchase', tx.error ?? 'Sold']],
        );
      },
    },
    'nft-custody': {
      title: custody,
      controls: {
        stage: choose('Listing stage', ['Before listing', 'List NFT', 'Seller bids'], 2),
      },
      run({ stage }) {
        chain.restore(start);
        if (stage) list();
        const tx = stage === 2 ? buy(seller, price) : null;
        const { owner, open, rows } = record();
        const route: Point[] = [
          [76, 180],
          [240, 180],
        ];
        return picture(
          custody,
          273,
          tx
            ? 'The market rejects its own seller as a buyer. The certificate stays in escrow.'
            : open
              ? 'The certificate contract now names the marketplace as owner.'
              : 'The seller owns the certificate and has no open listing.',
          belt(route) +
            wire([
              [240, 180],
              [402, 180],
            ]) +
            place(76, 180, holder(owner === seller)) +
            place(240, 180, cabinet(owner === market)) +
            place(402, 180, gate(!tx, !!tx)) +
            legend(76, 52, 'Certificate', offer.token_id, ink) +
            legend(402, 52, 'Asking price', open ? fmt(price) + ' earth' : 'None') +
            legend(76, 233, 'Seller', owner === seller ? 'Holds NFT' : 'Empty') +
            legend(240, 233, 'Escrow', open ? 'Listed' : 'Empty') +
            legend(402, 233, 'Seller bid', tx ? 'Rejected' : 'No bid') +
            (stage
              ? shipment(route, 0, tx?.ok === false ? 0.48 : 1, certificate(0.6))
              : shipment(
                  [
                    [76, 178],
                    [76, 154],
                    [76, 178],
                  ],
                  0,
                  1,
                  certificate(0.5),
                )) +
            (tx
              ? shipment(
                  [
                    [76, 180],
                    [160, 186],
                    [363, 180],
                    [160, 186],
                    [76, 180],
                  ],
                  0.48,
                  1,
                  coin(9, 'white'),
                )
              : ''),
          [...rows, ['Seller bid', tx?.error ?? 'None']],
        );
      },
    },
    'nft-fee': {
      title: fee,
      controls: { bid },
      run({ bid }) {
        list();
        const initial = account(seller),
          tx = buy(buyer, bid),
          net = account(seller) - initial,
          fees = account(market);
        const { rows } = record();
        const route: Point[] = [
            [70, 124],
            [202, 124],
          ],
          sellerPath: Point[] = [
            [202, 124],
            [299, 68],
            [410, 68],
          ],
          feePath: Point[] = [
            [202, 124],
            [299, 180],
            [410, 180],
          ];
        return picture(
          fee,
          247,
          tx.ok
            ? 'The market applies its fee to all ' +
                fmt(bid) +
                ' earth. The seller gets ' +
                fmt(net) +
                ' and the market retains ' +
                fmt(fees) +
                '.'
            : 'The bid is below the asking price. Neither account receives a payment.',
          belt(route) +
            belt(sellerPath) +
            belt(feePath) +
            place(70, 124, tray(31) + place(0, -5, coin(16, 'white'))) +
            place(202, 124, gate(tx.ok, !tx.ok)) +
            place(410, 68, tray(29) + place(0, -5, layers(20, (net * 32) / bid, 'hot', 7))) +
            place(410, 180, contract(29, 10) + (fees ? place(0, -22, coin(10)) : '')) +
            legend(70, 166, 'Bid', fmt(bid) + ' earth') +
            legend(202, 30, 'Ask', fmt(price) + ' earth', ink) +
            legend(410, 108, 'Seller', fmt(net) + ' earth') +
            legend(410, 215, 'Fee', fmt(fees) + ' earth') +
            label(202, 167, tx.ok ? 'Sold' : 'Rejected', accent) +
            shipment(tx.ok ? route : [...route, route[0]], 0, tx.ok ? 0.5 : 1, coin(11, 'white')) +
            (tx.ok ? shipment(sellerPath, 0.5, 1) + shipment(feePath, 0.5, 1, coin(7)) : ''),
          [
            ['Asking price', price],
            ['Payment offered', bid],
            ['Fee rate', query(chain, market, { get_fee: {} }).fee],
            ['Seller proceeds', net],
            ...rows,
          ],
        );
      },
    },
    'nft-withdraw': {
      title: cancel,
      controls: {
        sold: choose('Withdrawal time', ['Before sale', 'After sale']),
      },
      run({ sold }) {
        list();
        if (sold) checked(buy(buyer, price));
        const tx = chain.execute(seller, market, { withdraw_nft: { offering_id: offer.id } }, []);
        const { owner, rows } = record();
        const route: Point[] = [
          [240, 170],
          [tx.ok ? 74 : 406, 170],
        ];
        return picture(
          cancel,
          263,
          tx.ok
            ? 'The market cancels the listing and returns the certificate to its seller.'
            : 'The sale removed the listing. The seller cannot reclaim the buyer’s certificate.',
          wire([
            [74, 170],
            [406, 170],
          ]) +
            belt(route) +
            place(240, 170, cabinet(false)) +
            place(74, 170, holder(owner === seller)) +
            place(406, 170, holder(owner === buyer)) +
            legend(74, 48, 'Withdrawal', tx.ok ? 'Accepted' : 'Rejected') +
            legend(406, 48, 'Sale', sold ? 'Complete' : 'None', ink) +
            legend(74, 223, 'Seller', owner === seller ? 'Holds NFT' : 'Empty') +
            legend(240, 223, 'Escrow', 'No listing', ink) +
            legend(406, 223, 'Buyer', owner === buyer ? 'Holds NFT' : 'Empty') +
            shipment(route, 0, sold ? 0.55 : 1, certificate(0.65)) +
            (sold
              ? shipment(
                  [
                    [74, 170],
                    [202, 170],
                    [74, 170],
                  ],
                  0.55,
                  1,
                  slab(11, 3, 0, 'white'),
                )
              : ''),
          [...rows, ['Withdrawal', tx.error ?? 'Returned']],
        );
      },
    },
  };
}

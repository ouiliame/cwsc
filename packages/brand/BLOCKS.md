# CWScript block diagrams

A block diagram shows where a contract keeps something and what can move it. In the [Astroport case study](../../apps/web/src/content/casebook/astroport.mdx), Carol sends A and Bob receives C. The block on the conveyor represents the payment. The heights in a pool show how much the pool holds.

## Isometric grid and color

[The SVG primitives](../viz/blocks/grid.ts) use the Terran One cube with the CWScript square on its left face. The square on the router comes from the [original vector mark](logo.svg). The face transform uses its view box, so the letters stay in their original position.

A station has an integer origin on a 480-unit sheet. In its local plan, a point `(x, y, z)` projects to `(x - y, (x + y - 2z) / √3)`. A doubled grid puts the centers of odd-width faces on whole grid points. Heights can end between layers. Lines use a common width of 0.8 sheet units. The active curve and direction marks use twice that width.

The dark sheet uses `#1b1b1b` paper. Orange `#ff7700` marks the current input, selected path or moving payment. The other faces use neutral inks. On white paper, small orange labels use the darker accent in [tokens.css](tokens.css). Labels use Berkeley Mono with a system monospace fallback. The drawing retains its meaning in grayscale.

## Project logos on block faces

The [Astroport router](../viz/blocks/figures.ts) carries the CWScript square on the left and an Astroport plaque on the right. The [plaque helper](projects/marks.ts) returns a unit square with a plain backing and an embedded SVG. Its ten percent inset keeps the artwork clear of the edges. Theme changes affect the housing and leave the logo colors intact.

For a right face with edge length `edge` and base height `z`, the front corner of the top is the origin. The first column of the matrix follows the top edge toward the right. The second runs down the face.

```ts
const [x, y] = corner(0, edge, z + edge);
const [, rise] = corner(0, edge, 0);
const face = `<g transform="matrix(${edge} ${-rise} 0 ${2 * rise} ${x} ${y})">${plaque('astroport')}</g>`;
```

The web renderer imports `plaque` from `packages/brand/projects/marks.ts`. For figures that also run outside Vite, a placeholder inside the group keeps SVG imports out of the simulation. The [stamp function](../../apps/web/src/components/casebook/mark.ts) fills it for the initial drawing, interactive updates and SVG downloads. The [source list](projects/SOURCES.md) records the original files and licenses.

## Contract and account symbols

| Shape | Meaning | Reading the shape |
| --- | --- | --- |
| Cube | One object | A square face can carry the CWScript mark. |
| Slab | A layer of state | A flat plate represents a record. Several plates can form a directory. |
| Vented housing | Contract | Its top carries the state or objects that the contract manages. |
| Recessed tray | Account | An empty tray has no coin from this transfer. The account may have a previous balance. |
| Coin block | Transfer of an asset | A traveling cube stands for the labeled amount. A transfer label includes the asset. |
| Segmented stack | Stored quantity | Height measures the amount, including a partial top layer. Compared reserves share a scale. Separate assets such as LP shares and rewards have their own units. |
| Conveyor | Transfer with a direction | The chevron points toward the recipient. A return transfer can travel back along the same belt. |
| Wire | Contract call or query | A thin solid line connects the caller to the contract. A message travels as a flat plate. A dashed return line carries a reply. |
| Gate | Contract condition | The bar rises on success. A closed gate with a cross marks failure. Text names the result. |
| Meter | Scale or progress | Ticks measure height or blocks. A dashed reference line preserves the starting level or an even exchange. |

The opening diagram identifies the pools by their paired stacks. Those small stacks are symbols. The reserve and price comparison figures use measured heights. A chart square marks an actual quote, even if the order falls between two sampled amounts.

## Motion and rollback

An order crosses one connection at a time. The opening trip runs once on entry and has a replay button. The router sequence can advance one operation at a time. Its playback pauses at each operation long enough for the corresponding transfer to finish.

During a drag, only the height between two readings interpolates. Labels and tables show the contract result. A failed transaction sends blocks back along their incoming paths and restores the prior balances. The trace explains the attempt. Only the final account balances establish delivery.

With reduced motion, the same state changes appear immediately. The controls are native ranges, number inputs and buttons. The current operation has a pressed state. Each drawing has a description and an expandable plain table. The default picture and table are present in the HTML before the worker starts.

## Astroport simulations and embeds

[Blocks.astro](../../apps/web/src/components/casebook/Blocks.astro) accepts one figure ID per placement. The five IDs are `machine`, `reserves`, `curves`, `route` and `shares`. Each can appear independently. The [compact illustration](../../apps/web/src/components/casebook/Machine.astro) reuses the opening drawing without controls.

```mdx
import Blocks from '@/components/casebook/Blocks.astro'

<Blocks id="curves"/>
```

The URL stores changed inputs. Copy link also sets the figure anchor. Save SVG embeds the active inks and rebuilds the final geometry from the same readings. It omits the moving blocks and contains no font file or script.

[The simulation module](../viz/blocks/astroport.ts) loads the [route](../../contracts/ports/amm/astroport/scenario.json) and [staking](../../contracts/ports/amm/astroport/rewards.scenario.json) sources at build time and in the browser worker. Each experiment branches from its setup snapshot.

- The reserve figure reads the pool before and after a swap. A read-only CWScript query expresses the two balances or the payout and order as a decimal ratio. Spot prices exclude the fee. The price paid includes it.
- The comparison creates separate A/B markets with the same starting reserves. Each curve samples the pair's simulation query. The selected order also executes against both pools. The view checks the payout and fee against the swap event.
- The route reads each attempted swap from the interpreter trace. A rejected transaction has no committed transfer events. The table compares account balances on either side of the transaction.
- The liquidity figure uses the share token's balance, the pair's redemption query and the incentives contract's pending rewards. Each round trip returns exactly the B paid by the first swap. Block time drives the reward calculation.

A quote alone cannot establish settlement. For example, an offer of one base unit can round down to zero output and fail the spread check. [The contract tests](../viz/blocks/astroport.test.ts) cover this boundary, large orders, rollback and reward claims. [The browser tests](../../apps/web/src/components/casebook/blocks.test.mjs) cover the static page, keyboard controls, share links and downloads.

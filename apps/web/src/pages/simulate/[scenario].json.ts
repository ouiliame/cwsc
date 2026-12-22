import { resolve } from 'node:path';
import type { APIRoute } from 'astro';
import { catalog } from '../../../../../packages/viz/catalog';

export function getStaticPaths() {
  return catalog(resolve('../..')).map((bundle) => ({
    params: { scenario: bundle.scenario.id },
    props: { bundle },
  }));
}
export const GET: APIRoute = ({ props }) => Response.json(props.bundle);

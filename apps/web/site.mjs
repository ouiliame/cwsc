export const site = 'https://cwscript.com';
const path = (process.env.CWS_BASE_PATH ?? '').replace(/^\/+|\/+$/g, '');
export const base = path ? '/' + path + '/' : '/';

// Markdown links use site-root paths. Astro components use import.meta.env.BASE_URL.
export function localLinks() {
  return function visit(node) {
    if (node.type === 'link' && /^\/(?!\/)/.test(node.url)) {
      node.url = base + node.url.slice(1);
    }
    node.children?.forEach(visit);
  };
}

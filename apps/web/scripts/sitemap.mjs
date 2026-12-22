// Writes dist/sitemap.xml and dist/robots.txt from the built pages.
// A page is listed when it is its own canonical URL and is not marked noindex.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dist = process.argv[2] ?? new URL('../dist', import.meta.url).pathname
const urls = []
let origin
const walk = dir => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) walk(path)
    else if (entry.name === 'index.html') {
      const html = readFileSync(path, 'utf8')
      const canonical = html.match(/<link[^>]*rel="canonical"[^>]*>/)?.[0].match(/href="([^"]+)"/)?.[1]
      if (!canonical || /<meta[^>]*name="robots"[^>]*noindex/.test(html)) continue
      const url = new URL(canonical)
      const own = '/' + path.slice(dist.length).replace(/^\/+/, '').replace(/index\.html$/, '')
      if (url.pathname !== own) continue
      origin ??= url.origin
      urls.push(url.href)
    }
  }
}
walk(dist)
if (!urls.length) throw new Error(`No canonical pages found in ${dist}`)
urls.sort()
writeFileSync(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${u.replaceAll('&', '&amp;')}</loc></url>`).join('\n')}\n</urlset>\n`)
writeFileSync(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n`)
console.log(`sitemap.xml lists ${urls.length} pages`)

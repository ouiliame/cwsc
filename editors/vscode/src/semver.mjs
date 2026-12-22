// Keep the CLI lockfile solver. The extension host runs Node. Bind local
// functions because esbuild's dotted inject names lose CJS re-exports.
import semver from 'semver'
const order = semver.compare
const satisfies = semver.satisfies
export { order as 'Bun.semver.order', satisfies as 'Bun.semver.satisfies' }

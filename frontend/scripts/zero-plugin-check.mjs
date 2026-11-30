// The app without any first-party plugin still type-checks, test files included (PLG-16): copy
// `src` aside, delete every plugin folder, ship an empty plugin list and run `tsc`.
// Usage (from frontend/): node scripts/zero-plugin-check.mjs
import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const here = resolve(import.meta.dirname, '..')
const root = mkdtempSync(join(tmpdir(), 'rw-zero-plugin-'))
const tmp = join(root, 'frontend') // keeps the paths tests use to reach e2e/ and backend/
try {
  cpSync(join(here, 'src'), join(tmp, 'src'), { recursive: true })
  cpSync(join(here, 'e2e'), join(tmp, 'e2e'), { recursive: true })
  cpSync(join(here, 'tsconfig.app.json'), join(tmp, 'tsconfig.app.json'))
  symlinkSync(join(here, 'node_modules'), join(tmp, 'node_modules'), 'dir')
  symlinkSync(join(here, '..', 'backend'), join(root, 'backend'), 'dir')
  const plugins = join(tmp, 'src', 'plugins')
  const removed = readdirSync(plugins).filter((name) => statSync(join(plugins, name)).isDirectory())
  for (const name of removed) rmSync(join(plugins, name), { recursive: true })
  writeFileSync(
    join(plugins, 'index.ts'),
    "import type { FrontendPlugin } from './host'\n\nexport const FIRST_PARTY: FrontendPlugin[] = []\nexport { activatePlugins, isActive, openerOf, type FrontendPlugin } from './host'\n",
  )
  for (const name of readdirSync(plugins)) if (name.endsWith('.test.ts')) rmSync(join(plugins, name)) // they test the shipped plugins
  execFileSync(join(here, 'node_modules', '.bin', 'tsc'), ['-p', join(tmp, 'tsconfig.app.json'), '--noEmit', '--incremental', 'false'], { stdio: 'inherit' })
  console.log(`zero-plugin: type-check passes with ${removed.length} plugin folders removed (${removed.join(', ')})`)
} finally {
  rmSync(root, { recursive: true, force: true })
}

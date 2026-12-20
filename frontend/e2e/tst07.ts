// TST-07 (R1): SHA-256 of every fixture source file is identical before and after the E2E suite.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { fixtures } from './servers'

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
}

export function fixtureHashes(root = fixtures): Record<string, string> {
  return Object.fromEntries(walk(root).sort().map((f) => [relative(root, f), createHash('sha256').update(readFileSync(f)).digest('hex')]))
}

export const snapshotPath = () => join(process.env.E2E_WORKSPACE ?? '.', 'tst07-before.json')

export default function globalSetup() {
  writeFileSync(snapshotPath(), JSON.stringify(fixtureHashes()))
}

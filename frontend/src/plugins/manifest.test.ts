// @vitest-environment jsdom
// PLG-15: what each first-party plugin registers in the shell equals what its `plugin.json`
// declares under `contributes`, so the Library and the owner checks describe the real plugin.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import '../i18n'
import { registry } from '../shell/registry'
import { revealView } from './host'
import { FIRST_PARTY } from '.'

const POINTS = ['views', 'editors', 'panels', 'commands', 'overlays'] as const
type Point = (typeof POINTS)[number]

const snapshot = (): Record<Point, Set<string>> => ({
  views: new Set(registry.views.map((v) => v.id)),
  editors: new Set(registry.editors.keys()),
  panels: new Set(registry.panelTabs.map((p) => p.id)),
  commands: new Set(registry.commands.keys()),
  overlays: new Set(registry.overlays.map((o) => o.id)),
})

test.each(FIRST_PARTY.map((p) => [p.id, p] as const))('%s registers what its plugin.json contributes', (id, plugin) => {
  const before = snapshot()
  plugin.activate({ registry, revealView })
  const after = snapshot()
  const added = Object.fromEntries(POINTS.map((k) => [k, [...after[k]].filter((x) => !before[k].has(x)).sort()]))
  const manifest = JSON.parse(readFileSync(join(__dirname, '../../../plugins', id, 'plugin.json'), 'utf8')) as { contributes?: Partial<Record<Point, string[]>> }
  const declared = Object.fromEntries(POINTS.map((k) => [k, [...(manifest.contributes?.[k] ?? [])].sort()]))
  expect(added).toEqual(declared)
})

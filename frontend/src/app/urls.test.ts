// @vitest-environment jsdom
// URL contract (UI-31): every deep link a user may have saved opens the same editor with the same
// params, and an editor's own URL parses back to it. Structural work must keep this table green.
import '../i18n'
import '../i18n/lazy'
import { registry } from '../shell'
import { bootstrap } from './bootstrap'

beforeAll(() => bootstrap())

const LINKS = [
  '/cohort',
  '/queue',
  '/settings',
  '/segmentations',
  '/recycle-bin',
  '/radiomics',
  '/table/01JAAAAAAAAAAAAAAAAAAAAAAA',
  '/tasks/segment.nnunet',
  '/tasks/radiomics.pyradiomics?run=01JBBBBBBBBBBBBBBBBBBBBBBB',
  '/labeling/review',
  '/case/case_00001?item=case_00001.01.complete.-&layout=four-up',
]

function open(link: string) {
  const [path = '', query = ''] = link.split('?')
  const hits = [...registry.editors.values()]
    .map((e) => ({ type: e.type, params: e.match?.(path, new URLSearchParams(query)) ?? null }))
    .filter((h) => h.params !== null)
  return hits
}

test('every saved deep link opens exactly one editor, with the same params', () => {
  const table = Object.fromEntries(LINKS.map((l) => [l, open(l)]))
  for (const [link, hits] of Object.entries(table)) expect(hits, link).toHaveLength(1)
  expect(Object.fromEntries(Object.entries(table).map(([l, h]) => [l, h[0]]))).toMatchInlineSnapshot(`
    {
      "/case/case_00001?item=case_00001.01.complete.-&layout=four-up": {
        "params": {
          "caseId": "case_00001",
          "itemId": "case_00001.01.complete.-",
        },
        "type": "case",
      },
      "/cohort": {
        "params": {},
        "type": "cohort",
      },
      "/labeling/review": {
        "params": {
          "tableId": "review",
        },
        "type": "labeling",
      },
      "/queue": {
        "params": {},
        "type": "queue",
      },
      "/radiomics": {
        "params": {},
        "type": "radiomics",
      },
      "/recycle-bin": {
        "params": {},
        "type": "recycle-bin",
      },
      "/segmentations": {
        "params": {},
        "type": "segmentations",
      },
      "/settings": {
        "params": {},
        "type": "settings",
      },
      "/table/01JAAAAAAAAAAAAAAAAAAAAAAA": {
        "params": {
          "tableId": "01JAAAAAAAAAAAAAAAAAAAAAAA",
        },
        "type": "table",
      },
      "/tasks/radiomics.pyradiomics?run=01JBBBBBBBBBBBBBBBBBBBBBBB": {
        "params": {
          "runId": "01JBBBBBBBBBBBBBBBBBBBBBBB",
          "taskId": "radiomics.pyradiomics",
        },
        "type": "task",
      },
      "/tasks/segment.nnunet": {
        "params": {
          "taskId": "segment.nnunet",
        },
        "type": "task",
      },
    }
  `)
})

test("an editor's URL parses back to the same editor and params", () => {
  for (const link of LINKS) {
    const [hit] = open(link)
    const editor = registry.editors.get(hit!.type)!
    const url = editor.path?.('PID', hit!.params as never)
    expect(url, link).toBeDefined()
    const back = url!.replace(/^\/p\/PID/, '')
    expect(open(back)[0], link).toEqual(hit)
  }
})

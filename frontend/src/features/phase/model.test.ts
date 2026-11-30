// @vitest-environment jsdom
// PHS-01/04 helpers.
import { phaseOptions } from '../../lib'
import { guessAccept, guessRun } from './model'

test('phase options are the whole project vocabulary; an open one gets suggestions', () => {
  expect(phaseOptions(['NC', 'CM', 'NG', 'EX'])).toEqual(['NC', 'CM', 'NG', 'EX'])
  expect(phaseOptions([])).toContain('UNK')
})

test('a guess can be accepted only from the active analyzer run', () => {
  expect(guessRun({ source: 'analyzer:R1' }, 'R1')).toBe('R1')
  expect(guessRun({ source: 'analyzer:R1' }, 'R2')).toBeNull()
  expect(guessRun({ source: 'metadata' }, 'R1')).toBeNull()
  expect(guessRun({ source: 'manual' }, null)).toBeNull()
})

test('accept guess records the active run, or the metadata phase_guess', () => {
  expect(guessAccept({ source: 'analyzer:R1' }, 'R1')).toEqual({ source: 'analyzer_accept', accepted_run_id: 'R1' })
  expect(guessAccept({ source: 'phase_guess' }, null)).toEqual({ source: 'guess_accept' })
  expect(guessAccept({ source: 'phase' }, null)).toBeNull()
  expect(guessAccept({ source: 'manual' }, 'R1')).toBeNull()
})

// @vitest-environment jsdom
import { phaseOptions } from './phases'

test('phase options are the vocabulary as is, or the defaults when it is empty', () => {
  expect(phaseOptions(['NC', 'EA', 'PV'])).toEqual(['NC', 'EA', 'PV'])
  expect(phaseOptions([])).toContain('NP')
  expect(phaseOptions(undefined)).toContain('NP')
})

// @vitest-environment jsdom
// PHS-09: a vocabulary is offered as it is; without one, the phases in use, else suggestions.
import { expect, test } from 'vitest'

import { phaseOptions } from './phases'

test('vocabulary first, then the phases in use, then suggestions', () => {
  expect(phaseOptions(['NC', 'CM', 'NG', 'EX'], ['ART'])).toEqual(['NC', 'CM', 'NG', 'EX'])
  expect(phaseOptions([], ['ART', 'PV', 'UNK'])).toEqual(['ART', 'PV', 'UNK'])
  expect(phaseOptions(null)).toEqual(['NC', 'CMP', 'NP', 'EP', 'UNK'])
})

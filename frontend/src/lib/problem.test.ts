// UI-18 / FE-09 (AUD-A6-12): one helper words every problem for toasts and notes, with its actions.
import { expect, test, vi } from 'vitest'

import '../i18n'
import { ProblemError, toProblemError } from '../api/problem'
import { problemActions, problemButton, problemMessage, problemToastText } from './problem'

test('the cause first, then the plain title; other errors use the fallback or their message', () => {
  expect(problemMessage(new ProblemError(409, 'conflict', 'Conflict', 'Another derived variable uses "x"'))).toBe('Another derived variable uses "x"')
  const generic = toProblemError(409, { type: '/problems/derived-root-required', title: 'Derived root required' }, 'x')
  expect(problemMessage(generic)).not.toBe('')
  expect(problemMessage(new TypeError('Failed to fetch'), 'Could not save')).toBe('Could not save')
  expect(problemMessage(new Error('boom'))).toBe('boom')
  expect(problemMessage('?')).toBe('Something went wrong')
  // UI-18: an unreachable server reads in plain words when the caller gives no fallback
  expect(problemMessage(new TypeError('Failed to fetch'))).toBe('Cannot reach the server')
})

test('a toast names the next steps', () => {
  const e = toProblemError(409, { type: '/problems/derived-root-required', title: 't', detail: 'Choose a derived folder first', actions: ['choose_derived_root'] }, 'x')
  expect(problemActions(e)).toEqual(['Choose the output folder'])
  expect(problemToastText(e)).toBe('Choose a derived folder first Next: Choose the output folder.')
  expect(problemToastText(new Error('boom'))).toBe('boom')
})

// TSK-18: a resume refused for changed code offers resuming with the changes accepted, as a button
test('a next step the caller handles becomes a button; others stay text', () => {
  const changed = new ProblemError(409, '/problems/job-conflict', 'Job conflict', 'Cannot resume: the task code changed', ['accept_changes'])
  const run = vi.fn()
  const button = problemButton(changed, { accept_changes: run })
  expect(button?.label).toBe('Resume with the changes (recorded with the run)')
  button?.run()
  expect(run).toHaveBeenCalledOnce()
  expect(problemButton(changed, {})).toBeUndefined()
  expect(problemButton(new Error('x'), { accept_changes: run })).toBeUndefined()
})

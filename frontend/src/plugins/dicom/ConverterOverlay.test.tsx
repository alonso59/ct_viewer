// @vitest-environment jsdom
// UI-25 / DCM-25 on the recorded API (TST-04): source → settings → dry run → run → result with the three
// next steps. The recording converted `dicom/P900` of the fixtures (one series, one scout).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, vi } from 'vitest'

import '../../i18n'
import '../../i18n/lazy'
import { api, keys, ProblemError, type SourceBatchPlan, type SourceOperation, type TaskList } from '../../api'
import { fmtBytes } from '../../lib'
import ConverterOverlay from './ConverterOverlay'
import { defaultDatasetName, useConverter } from './store'

const taskCatalog = (computeProfiles: string[] | null): TaskList => ({
  tasks: computeProfiles === null ? [] : [{
    manifest: {
      id: 'dicom.convert',
      settings_schema: {
        properties: {
          compute_profile: {
            enum: computeProfiles,
            'x-enumNames': computeProfiles.map((id) => id || 'In the app'),
          },
        },
      },
    },
  }],
} as unknown as TaskList)

function renderOverlay(taskList?: TaskList) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  if (taskList) qc.setQueryData(keys.tasks(), taskList)
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  return qc
}

async function recordedOperation(): Promise<SourceOperation> {
  const [operation] = await api.listSourceOperations()
  if (!operation) throw new Error('Missing recorded source operation')
  return api.getSourceOperation(operation.operation_id)
}

afterEach(() => { useConverter.getState().close(); vi.restoreAllMocks() })

test('scheduler profile defaults to in-app and is omitted from the default source plan', async () => {
  const recorded = await recordedOperation()
  const scan: SourceOperation = {
    ...recorded,
    source: '/data/dicom/P900',
    project_id: null,
    purpose: 'convert',
    status: 'queued',
    stage: 'planning',
    work_kind: 'estimate',
    estimate: null,
    conversion_run: null,
    conversion_run_id: null,
  }
  const start = vi.spyOn(api, 'startSourceOperation').mockResolvedValue(scan)
  const convert = vi.spyOn(api, 'convertSourceOperation')
  useConverter.getState().show({ source: scan.source, pid: null })
  renderOverlay(taskCatalog(['', 'cpu']))
  expect(await screen.findByLabelText('Where to run')).toHaveValue('')
  fireEvent.click(screen.getByRole('button', { name: 'Analysis' }))
  await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({
    settings: { target_profile: 'generic', phase_analyzer: true, anonymize: 'none' },
  })))
  expect(convert).not.toHaveBeenCalled()
})

test('a selected CPU profile is included in source-operation plan settings', async () => {
  const recorded = await recordedOperation()
  const scan: SourceOperation = {
    ...recorded,
    source: '/data/dicom/P900',
    project_id: null,
    purpose: 'convert',
    status: 'queued',
    stage: 'planning',
    work_kind: 'estimate',
    estimate: null,
    conversion_run: null,
    conversion_run_id: null,
  }
  const start = vi.spyOn(api, 'startSourceOperation').mockResolvedValue(scan)
  const convert = vi.spyOn(api, 'convertSourceOperation')
  useConverter.getState().show({ source: scan.source, pid: null })
  renderOverlay(taskCatalog(['', 'cpu']))
  fireEvent.change(await screen.findByLabelText('Where to run'), { target: { value: 'cpu' } })
  fireEvent.click(screen.getByRole('button', { name: 'Analysis' }))
  await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({
    settings: { target_profile: 'generic', phase_analyzer: true, anonymize: 'none', compute_profile: 'cpu' },
  })))
  expect(convert).not.toHaveBeenCalled()
})

test('a selected profile that disappears blocks analysis and conversion', async () => {
  const start = vi.spyOn(api, 'startSourceOperation')
  const convert = vi.spyOn(api, 'convertSourceOperation')
  useConverter.getState().show({ source: '/data/dicom/P900', pid: null })
  const qc = renderOverlay(taskCatalog(['', 'cpu']))
  fireEvent.change(await screen.findByLabelText('Where to run'), { target: { value: 'cpu' } })
  qc.setQueryData(keys.tasks(), taskCatalog(null))
  expect(await screen.findByRole('alert')).toHaveTextContent('selected scheduler profile is no longer available')
  expect(screen.getByRole('button', { name: 'Analysis' })).toBeDisabled()
  expect(start).not.toHaveBeenCalled()
  expect(convert).not.toHaveBeenCalled()
})

test('the scheduler profile picker is absent when the task schema has no profile choices', async () => {
  useConverter.getState().show({ source: '/data/dicom/P900', pid: null })
  renderOverlay(taskCatalog(null))
  expect(await screen.findByRole('button', { name: 'Analysis' })).toBeEnabled()
  expect(screen.queryByLabelText('Where to run')).not.toBeInTheDocument()
})

test('U08 restores a completed background Open result through the shared window', async () => {
  const id = '01JSYNTHOPENBACKGROUND00000'
  const result = await api.getSourceOperation(id)
  expect(result.purpose).toBe('open')
  const open = vi.spyOn(api, 'openSourceOperation')
  useConverter.getState().attach(id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  const button = await screen.findByRole('button', { name: 'Open in viewer' })
  expect(screen.getByRole('dialog', { name: 'Open file or folder' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Analysis' })).not.toBeInTheDocument()
  fireEvent.click(button)
  await waitFor(() => expect(open).toHaveBeenCalledWith(id))
  await waitFor(() => expect(useConverter.getState().open).toBe(false))
})

test.each([false, true])('U07 refreshes cancellation progress without controlling a newer attempt (%s)', async (newAttempt) => {
  const result = await api.getSourceOperation('01JSYNTHOPENBACKGROUND00000')
  const cached: SourceOperation = { ...result, status: 'running', stage: 'discovering', revision: 10, attempt: 1, progress_stage: 'waiting_for_resources' }
  let current = cached
  vi.spyOn(api, 'getSourceOperation').mockImplementation(async () => current)
  const cancel = vi.spyOn(api, 'cancelSourceOperation').mockResolvedValue({ ...cached, status: 'cancelled', cleanup_verified: true })
  useConverter.getState().attach(cached.operation_id, true)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  const button = await screen.findByRole('button', { name: /^Cancel$/ })
  current = { ...cached, revision: 11, attempt: newAttempt ? 2 : 1 }
  fireEvent.click(button)
  fireEvent.click(await screen.findByRole('button', { name: 'Yes, cancel' }))
  if (newAttempt) {
    await waitFor(() => expect(useConverter.getState().error).toBeInstanceOf(Error))
    fireEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(await screen.findByText('This work was restarted meanwhile. Check it before cancelling.')).toBeVisible()
    expect(cancel).not.toHaveBeenCalled()
  } else {
    await waitFor(() => expect(cancel).toHaveBeenCalledWith(cached.operation_id, { expected_revision: 11, expected_attempt: 1 }))
  }
})

test.each([false, true])('U10 displays a measured conversion range and prefers live remaining work (running: %s)', async (running) => {
  const recorded = await recordedOperation()
  if (!recorded.estimate || !recorded.conversion_run) throw new Error('Missing recorded conversion')
  const historical = { basis: 'history' as const, confidence: 'low' as const, sample_count: 6, remaining_units: 1, estimated_s: 20, lower_s: 10, upper_s: 30 }
  const operation: SourceOperation = {
    ...recorded, status: running ? 'running' : 'completed', stage: running ? 'converting' : 'ready',
    work_kind: running ? 'convert' : 'estimate', phase_run: null,
    estimate: { ...recorded.estimate, conversion_time: { ...historical, lower_s: running ? 900 : 10, estimated_s: running ? 1000 : 20, upper_s: running ? 1100 : 30 } },
    conversion_run: running ? { ...recorded.conversion_run, status: 'running', conversion_time: historical } : null,
  }
  vi.spyOn(api, 'getSourceOperation').mockResolvedValue(operation)
  useConverter.getState().attach(operation.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByText('Conversion: about 10–30 s left (6 measured series, low confidence).')).toBeVisible()
  expect(screen.getByText('Discovery, registration and phase analysis are excluded.')).toBeVisible()
  expect(screen.queryByText(/unknown until compatible/)).not.toBeInTheDocument()
})

test('shows converted bytes and speed while the conversion time is unknown, and drops them once it is known', async () => {
  const recorded = await recordedOperation()
  if (!recorded.conversion_run) throw new Error('Missing recorded conversion run')
  const unknown = { basis: 'unknown' as const, confidence: 'unknown' as const, sample_count: 2, remaining_units: 3, estimated_s: null, lower_s: null, upper_s: null }
  const progress = { done: 1, total: 4, stage_done: 1, stage_total: 4, bytes_done: 500_000_000, bytes_total: 2_000_000_000, bytes_per_s: 10_000_000 }
  const operation: SourceOperation = { ...recorded, status: 'running', stage: 'converting', work_kind: 'convert', phase_run: null, conversion_run: { ...recorded.conversion_run, status: 'running', conversion_time: unknown, progress } }
  const get = vi.spyOn(api, 'getSourceOperation').mockResolvedValue(operation)
  useConverter.getState().attach(operation.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByText('500 MB of 2 GB converted · 25%')).toBeVisible()
  expect(screen.getByText('Speed: 10 MB per second')).toBeVisible()
  get.mockResolvedValue({ ...operation, conversion_run: { ...operation.conversion_run!, conversion_time: { basis: 'history', confidence: 'low', sample_count: 6, remaining_units: 3, estimated_s: 20, lower_s: 10, upper_s: 30 } } })
  await waitFor(() => expect(screen.queryByText(/converted · 25%/)).toBeNull(), { timeout: 4000 })
})

test.each([false, true])('D29 retries and cancels only the separate phase run (project: %s)', async (inProject) => {
  const recorded = await recordedOperation()
  if (!recorded.conversion_run) throw new Error('Missing recorded conversion run')
  const phaseId = '01ARZ3NDEKTSV4RRFFQ69G5FAV'
  const phase = { ...recorded.conversion_run, run_id: phaseId, task: { id: 'analyzer.phase', version: '1.0.0', manifest_hash: 'phase' }, status: 'failed' as const, attempts: 2, cleanup_verified: true, execution: { phase_step: true, cleanup_verified: true }, progress: { done: 0, total: 1, stage_done: 0, stage_total: 1 }, counts: { items: 1, ok: 0, failed: 1, skipped: 0, pending: 0 }, error: 'Phase batch failed' }
  const operation: SourceOperation = { ...recorded, project_id: inProject ? 'project-phase' : null, phase_run: phase }
  const get = vi.spyOn(api, 'getSourceOperation').mockResolvedValue(operation)
  const start = { run_id: phaseId, job_id: 'phase-attempt-3', status: 'queued' as const }
  const resume = vi.spyOn(api, inProject ? 'resumeTaskRun' : 'resumeWorkspaceRun').mockImplementation(async () => {
    get.mockResolvedValue({ ...operation, phase_run: { ...phase, status: 'running', attempts: 3, error: null } })
    return start
  })
  const cancel = vi.spyOn(api, inProject ? 'cancelTaskRun' : 'cancelWorkspaceRun').mockResolvedValue(phase as never)
  const conversion = vi.spyOn(api, 'resumeSourceOperation')
  useConverter.getState().attach(operation.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Retry phase analysis' }))
  await waitFor(() => expect(resume).toHaveBeenCalledWith(...(inProject ? ['project-phase', phaseId, { expected_attempt: 2 }] : [phaseId, { expected_attempt: 2 }])))
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel phase analysis' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Yes, cancel' }))
  await waitFor(() => expect(cancel).toHaveBeenCalledWith(...(inProject ? ['project-phase', phaseId, { expected_attempt: 3 }] : [phaseId, { expected_attempt: 3 }])))
  expect(conversion).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Show the result' })).toBeEnabled()
})

test('D29 keeps polling phase after conversion completes and minimizes while phase is active', async () => {
  const recorded = await recordedOperation()
  if (!recorded.phase_run) throw new Error('Missing recorded phase run')
  const pending: SourceOperation = { ...recorded, phase_run: { ...recorded.phase_run, status: 'running', progress: { done: 1, total: 2, stage_done: 1, stage_total: 2 } } }
  const get = vi.spyOn(api, 'getSourceOperation').mockResolvedValue(pending)
  useConverter.getState().attach(recorded.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByText('1 of 2 rows analyzed')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Minimize window' }))
  expect(screen.getByTestId('conv-chip')).toHaveTextContent('Phase analysis')
  get.mockResolvedValue({ ...recorded, phase_run: { ...recorded.phase_run, status: 'completed' } })
  await waitFor(() => expect(screen.getByTestId('conv-chip')).toHaveTextContent('Completed'), { timeout: 3000 })
  fireEvent.click(screen.getByRole('button', { name: 'Show' }))
  const panel = screen.getByRole('region', { name: 'Phase analysis' })
  expect(within(panel).getByText('Completed')).toBeInTheDocument()
  expect(within(panel).queryByRole('button', { name: 'Cancel phase analysis' })).toBeNull()
})

test('D29 never enables phase retry with unverified cleanup', async () => {
  const recorded = await recordedOperation()
  if (!recorded.phase_run) throw new Error('Missing recorded phase run')
  vi.spyOn(api, 'getSourceOperation').mockResolvedValue({ ...recorded, phase_run: { ...recorded.phase_run, status: 'interrupted', cleanup_verified: false, execution: { phase_step: true, cleanup_verified: false } } })
  useConverter.getState().attach(recorded.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByRole('button', { name: 'Retry phase analysis' })).toBeDisabled()
})

test('D29 requires completed conversion before retrying phase', async () => {
  const recorded = await recordedOperation()
  if (!recorded.phase_run || !recorded.conversion_run) throw new Error('Missing recorded runs')
  vi.spyOn(api, 'getSourceOperation').mockResolvedValue({ ...recorded, status: 'interrupted', conversion_run: { ...recorded.conversion_run, status: 'interrupted' }, phase_run: { ...recorded.phase_run, status: 'interrupted', cleanup_verified: true, execution: { phase_step: true, cleanup_verified: true } } })
  useConverter.getState().attach(recorded.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByRole('button', { name: 'Retry phase analysis' })).toBeDisabled()
})

test('UI-28 restores a conversion from the server using its stored opaque ID', async () => {
  const operation = await recordedOperation()
  const get = vi.spyOn(api, 'getSourceOperation').mockResolvedValue(operation)
  useConverter.getState().close()
  useConverter.getState().attach(operation.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByRole('button', { name: 'Show the result' })).toBeInTheDocument()
  expect(get).toHaveBeenCalledWith(operation.operation_id)
  expect(useConverter.getState().source).toBe(operation.source)
  expect(useConverter.getState().run?.rid).toBe(operation.conversion_run_id)
  useConverter.getState().close()
  vi.restoreAllMocks()
})

test.each([false, true])('UI-28 resumes the same interrupted server operation (pending receipt: %s)', async (pending) => {
  const completed = await recordedOperation()
  if (!completed.conversion_run) throw new Error('Missing recorded conversion run')
  const command = { expected_revision: completed.revision, expected_attempt: completed.attempt, expected_run_attempt: completed.conversion_run.attempts }
  const interrupted: SourceOperation = { ...completed, revision: pending ? completed.revision + 1 : completed.revision, status: 'interrupted', cleanup_verified: true, conversion_run: { ...completed.conversion_run, status: 'interrupted' }, pending_control: pending ? { action: 'resume', request: command, run_attempt: completed.conversion_run.attempts, request_id: 'opaque-receipt' } : null }
  const running: SourceOperation = { ...completed, status: 'running', cleanup_verified: false, revision: completed.revision + 1, attempt: completed.attempt + 1, conversion_run: { ...completed.conversion_run, status: 'running', attempts: 2 } }
  const get = vi.spyOn(api, 'getSourceOperation').mockResolvedValue(interrupted)
  const resume = vi.spyOn(api, 'resumeSourceOperation').mockImplementation(async () => { get.mockResolvedValue(running); return running })
  useConverter.getState().attach(interrupted.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Resume' }))
  await waitFor(() => expect(resume).toHaveBeenCalledWith(interrupted.operation_id, command))
  expect(await screen.findByRole('button', { name: 'Cancel conversion' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Show the result' })).toBeNull()
  expect(useConverter.getState().run?.rid).toBe(completed.conversion_run_id)
})

test.each([false, true])('D23 retries only recorded failures and shows pending work (pending receipt: %s)', async (pending) => {
  const completed = await recordedOperation()
  if (!completed.conversion_run) throw new Error('Missing recorded conversion run')
  const command = { expected_revision: completed.revision, expected_attempt: completed.attempt, expected_run_attempt: completed.conversion_run.attempts }
  const interrupted: SourceOperation = { ...completed, status: 'interrupted', cleanup_verified: true, conversion_run: { ...completed.conversion_run, status: 'interrupted', counts: { items: 3, ok: 1, failed: 1, pending: 1, skipped: 0, converted: 1 } }, pending_control: pending ? { action: 'retry_failed', request: command, run_attempt: completed.conversion_run.attempts, request_id: 'retry-receipt' } : null }
  const get = vi.spyOn(api, 'getSourceOperation').mockResolvedValue(interrupted)
  const retry = vi.spyOn(api, 'retryFailedSourceOperation').mockImplementation(async () => {
    const running = { ...interrupted, status: 'running' as const, pending_control: null, cleanup_verified: false }
    get.mockResolvedValue(running)
    return running
  })
  const resume = vi.spyOn(api, 'resumeSourceOperation')
  useConverter.getState().attach(interrupted.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByText('1 converted · 1 failed · 1 pending')).toBeInTheDocument()
  if (pending) expect(screen.getByRole('button', { name: 'Resume' })).toBeDisabled()
  else expect(screen.getByRole('button', { name: 'Resume' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Retry failed' }))
  await waitFor(() => expect(retry).toHaveBeenCalledWith(interrupted.operation_id, command))
  expect(resume).not.toHaveBeenCalled()
})

test.each([false, true])('D23 blocks retry when cleanup is unknown or no failures remain (%s)', async (noFailures) => {
  const completed = await recordedOperation()
  if (!completed.conversion_run) throw new Error('Missing recorded conversion run')
  const interrupted: SourceOperation = { ...completed, status: 'interrupted', cleanup_verified: noFailures, conversion_run: { ...completed.conversion_run, status: 'interrupted', counts: { items: 2, ok: 1, failed: noFailures ? 0 : 1, pending: noFailures ? 1 : 0, skipped: 0 } } }
  vi.spyOn(api, 'getSourceOperation').mockResolvedValue(interrupted)
  useConverter.getState().attach(interrupted.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  await screen.findByRole('button', { name: 'Resume' })
  if (noFailures) expect(screen.queryByRole('button', { name: 'Retry failed' })).toBeNull()
  else expect(screen.getByRole('button', { name: 'Retry failed' })).toBeDisabled()
})

test('UI-28 reads bounded plan pages and forwards filter/cursor controls', async () => {
  const completed = await recordedOperation()
  const ready: SourceOperation = { ...completed, status: 'completed', stage: 'ready', work_kind: 'estimate', conversion_run: null, conversion_run_id: null }
  const page = await api.sourceOperationPlan(ready.operation_id)
  vi.spyOn(api, 'getSourceOperation').mockResolvedValue(ready)
  const plan = vi.spyOn(api, 'sourceOperationPlan').mockImplementation(async (_id, options) => ({ ...page, total: page.items.length * 2, next_cursor: options?.cursor ? null : 'next-opaque-page', items: options?.cursor ? page.items.map((row) => ({ ...row, case_id: `other-${row.case_id}` })) : page.items }))
  useConverter.getState().attach(ready.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  const next = await screen.findByRole('button', { name: 'Next page' })
  await waitFor(() => expect(next).toBeEnabled())
  fireEvent.click(next)
  await waitFor(() => expect(plan).toHaveBeenCalledWith(ready.operation_id, { cursor: 'next-opaque-page', action: undefined }))
  fireEvent.change(screen.getByRole('combobox', { name: 'Show series' }), { target: { value: 'skip' } })
  await waitFor(() => expect(plan).toHaveBeenLastCalledWith(ready.operation_id, { cursor: undefined, action: 'skip' }))
})

test('DCM-15 re-estimates changed options in the same operation and inventory', async () => {
  const completed = await recordedOperation()
  const ready: SourceOperation = { ...completed, status: 'completed', stage: 'ready', work_kind: 'estimate', conversion_run: null, conversion_run_id: null, dataset_name: 'original-output' }
  const get = vi.spyOn(api, 'getSourceOperation').mockResolvedValue(ready)
  const start = vi.spyOn(api, 'startSourceOperation')
  const refresh = vi.spyOn(api, 'estimateSourceOperation').mockImplementation(async () => {
    const updated: SourceOperation = { ...ready, revision: ready.revision + 1, attempt: ready.attempt + 1, plan_attempt: (ready.plan_attempt ?? 0) + 1, dataset_name: 'revised-output', settings: { ...ready.settings, phase_analyzer: false, anonymize: 'basic' } }
    get.mockResolvedValue(updated)
    return updated
  })
  useConverter.getState().attach(ready.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
  expect(useConverter.getState().operationId).toBe(ready.operation_id)
  fireEvent.change(screen.getByRole('textbox', { name: 'Dataset name' }), { target: { value: 'revised-output' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /phase analyzer/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Anonymize/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Analysis' }))
  await waitFor(() => expect(refresh).toHaveBeenCalledWith(ready.operation_id, { expected_revision: ready.revision, expected_attempt: ready.attempt, settings: { target_profile: 'generic', phase_analyzer: false, anonymize: 'basic' }, name: 'revised-output', destination: ready.source.replace(/\/[^/]*$/, '') }))
  expect(start).not.toHaveBeenCalled()
  expect(await screen.findByRole('button', { name: /Convert \d+ series/ })).toBeEnabled()
  expect(useConverter.getState().settings.name).toBe('revised-output')
})

test('DCM-15 changing the destination starts a workspace operation instead of reusing the project plan', async () => {
  const completed = await recordedOperation()
  const [project] = await api.listProjects()
  if (!project) throw new Error('Missing recorded project')
  const ready: SourceOperation = { ...completed, project_id: project.project_id, status: 'completed', stage: 'ready', work_kind: 'estimate', conversion_run: null, conversion_run_id: null }
  const pending: SourceOperation = { ...ready, operation_id: '01ARZ3NDEKTSV4RRFFQ69G5FAV', project_id: null, status: 'queued', stage: 'discovering', estimate: null, plan_attempt: null }
  vi.spyOn(api, 'getSourceOperation').mockImplementation(async (id) => id === ready.operation_id ? ready : pending)
  const start = vi.spyOn(api, 'startSourceOperation').mockResolvedValue(pending)
  const refresh = vi.spyOn(api, 'estimateSourceOperation').mockResolvedValue(ready)
  useConverter.getState().attach(ready.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
  fireEvent.click(screen.getByRole('button', { name: 'As a dataset (no project)' }))
  fireEvent.click(screen.getByRole('button', { name: 'Analysis' }))
  await waitFor(() => expect(start).toHaveBeenCalledWith(expect.objectContaining({ path: ready.source, project_id: null })))
  expect(refresh).not.toHaveBeenCalled()
})

test('D22 refreshes a stale dry-run fence without replaying the rejected command', async () => {
  const completed = await recordedOperation()
  const ready: SourceOperation = { ...completed, status: 'completed', stage: 'ready', work_kind: 'estimate', conversion_run: null, conversion_run_id: null }
  const latest: SourceOperation = { ...ready, revision: ready.revision + 2, attempt: ready.attempt + 1 }
  const get = vi.spyOn(api, 'getSourceOperation').mockResolvedValue(ready)
  const refresh = vi.spyOn(api, 'estimateSourceOperation').mockImplementationOnce(async () => {
    get.mockResolvedValue(latest)
    throw new ProblemError(409, 'job-conflict', 'The plan changed')
  }).mockResolvedValue(latest)
  useConverter.getState().attach(ready.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
  fireEvent.click(screen.getByRole('button', { name: 'Analysis' }))
  await screen.findByRole('alert')
  await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
  expect(refresh).toHaveBeenCalledTimes(1)
  fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
  fireEvent.click(screen.getByRole('button', { name: 'Analysis' }))
  await waitFor(() => expect(refresh).toHaveBeenLastCalledWith(ready.operation_id, expect.objectContaining({ expected_revision: latest.revision, expected_attempt: latest.attempt })))
})

test('UI-18 preserves background dry-run refusal actions for non-DICOM sources', async () => {
  const completed = await recordedOperation()
  const failed: SourceOperation = { ...completed, source: '/data/nifti', status: 'failed', stage: 'planning', work_kind: 'estimate', estimate: null, conversion_run_id: null, conversion_run: null, error: 'No DICOM files in nifti; 1 NIfTI files found', problem: { status: 415, type: '/problems/unsupported-format', title: 'Unsupported format', detail: 'No DICOM files in nifti; 1 NIfTI files found', actions: ['open', 'import_as:nifti-files', 'choose_another_path'] } }
  vi.spyOn(api, 'getSourceOperation').mockResolvedValue(failed)
  useConverter.getState().attach(failed.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent(failed.error!)
  expect(screen.getByRole('button', { name: 'View without a project' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Create project from this' })).toBeEnabled()
  fireEvent.click(screen.getByRole('button', { name: 'Choose another file or folder' }))
  expect(useConverter.getState()).toMatchObject({ operationId: null, requestKey: null, step: 'source' })
})

test.each([900, null])('D27 shows the runner memory requirement and budget (%s MiB)', async (required) => {
  const completed = await recordedOperation()
  if (!completed.conversion_run || !('dataset_dir' in completed.conversion_run)) throw new Error('Missing recorded workspace run')
  const waiting: SourceOperation = { ...completed, status: 'waiting_for_resources', error: null, conversion_run: { ...completed.conversion_run, status: 'waiting_for_resources', resource_wait: { budget_mb: 512, required_mb: required, reason: required === null ? 'unknown_geometry' : 'memory_budget' } } }
  vi.spyOn(api, 'getSourceOperation').mockResolvedValue(waiting)
  useConverter.getState().attach(waiting.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByText(required === null ? /geometry does not provide a reliable memory estimate/ : /Estimated memory: 900 MiB.*budget: 512 MiB/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Cancel conversion' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Show the result' })).toBeNull()
})

test('DCM-16 distinguishes committed volume progress from phase metadata progress', async () => {
  const completed = await recordedOperation()
  if (!completed.conversion_run || !('dataset_dir' in completed.conversion_run)) throw new Error('Missing recorded workspace run')
  const analyzing: SourceOperation = { ...completed, status: 'running', conversion_run: { ...completed.conversion_run, status: 'running', progress: { done: 1, total: 1, stage: 'analyzing', stage_done: 0, stage_total: 1 } } }
  vi.spyOn(api, 'getSourceOperation').mockResolvedValue(analyzing)
  useConverter.getState().attach(analyzing.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByText('Analyzing phase · 0 / 1')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Cancel conversion' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Show the result' })).toBeNull()
})

test('D24 waits for registration while native conversion is complete and can minimize', async () => {
  const completed = await recordedOperation()
  const registering: SourceOperation = { ...completed, status: 'reconciling', stage: 'registering', phase_run: null }
  const get = vi.spyOn(api, 'getSourceOperation').mockResolvedValue(registering)
  useConverter.getState().attach(registering.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByText('Saving results…')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Show the result' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Minimize window' }))
  expect(screen.getByTestId('conv-chip')).toHaveTextContent('Saving results…')
  get.mockResolvedValue({ ...completed, phase_run: null })
  await waitFor(() => expect(screen.getByTestId('conv-chip')).toHaveTextContent('Completed'), { timeout: 3000 })
})

test('U09 cancels registration, waits for workers and resumes metadata despite completed pixels', async () => {
  const completed = await recordedOperation()
  const [project] = await api.listProjects()
  if (!project) throw new Error('Missing recorded project')
  const [summary] = await api.listTaskRuns(project.project_id)
  if (!summary) throw new Error('Missing recorded task run')
  const native = await api.getTaskRun(project.project_id, summary.run_id)
  const registering: SourceOperation = { ...completed, project_id: project.project_id, conversion_run_id: native.run_id, conversion_run: { ...native, status: 'completed', phase_run_id: null }, status: 'reconciling', stage: 'registering', phase_run: null }
  const stopping: SourceOperation = { ...registering, status: 'cancelling' }
  const stopped: SourceOperation = { ...registering, status: 'cancelled', cleanup_verified: true }
  const get = vi.spyOn(api, 'getSourceOperation').mockResolvedValue(registering)
  const cancel = vi.spyOn(api, 'cancelSourceOperation').mockImplementation(async () => { get.mockResolvedValue(stopping); return stopping })
  const resume = vi.spyOn(api, 'resumeSourceOperation').mockImplementation(async () => { get.mockResolvedValue(registering); return registering })
  useConverter.getState().attach(registering.operation_id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel conversion' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Yes, cancel' }))
  await screen.findByText('Cancelling…')
  expect(cancel).toHaveBeenCalledWith(registering.operation_id, expect.objectContaining({ expected_run_attempt: native.attempts }))
  expect(screen.queryByRole('button', { name: 'Resume' })).toBeNull()
  get.mockResolvedValue(stopped)
  await screen.findByRole('button', { name: 'Resume' }, { timeout: 2500 })
  // a stopped conversion leads to Resume, not to a result page
  expect(screen.queryByRole('button', { name: 'Show the result' })).toBeNull()
  expect(screen.getByText('The conversion stopped. Resume it below to continue where it left off.')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
  await waitFor(() => expect(resume).toHaveBeenCalledWith(registering.operation_id, expect.objectContaining({ expected_run_attempt: native.attempts })))
})

test('converts a DICOM folder into a workspace dataset without a project', async () => {
  const completed = await recordedOperation()
  const ready: SourceOperation = { ...completed, stage: 'ready', work_kind: 'estimate', conversion_run_id: null, conversion_run: null }
  const get = vi.spyOn(api, 'getSourceOperation').mockResolvedValue(ready)
  const realConvert = api.convertSourceOperation.bind(api)
  vi.spyOn(api, 'convertSourceOperation').mockImplementation(async (...args) => {
    get.mockResolvedValue(completed)
    return realConvert(...args)
  })
  useConverter.getState().show({ source: '/data/dicom/P900', pid: null })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ConverterOverlay />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  // A prefilled source starts on Settings (Open mode on DICOM)
  expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Settings')
  // AUD-A5-16 (NFR-17): the suggested name is neutral, never the (patient) folder name
  const name = defaultDatasetName()
  expect(screen.getByDisplayValue(name)).toBeInTheDocument()
  expect(screen.queryByDisplayValue('P900')).toBeNull()
  expect(screen.getByRole('checkbox', { name: /phase analyzer/ })).toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: 'Analysis' }))
  const convert = await screen.findByRole('button', { name: 'Convert 1 series' })
  // DCM-06 (AUD-A2-13): which series is skipped and why; storage in the unit that fits
  expect(screen.getByText('2 series · 1 skipped')).toBeInTheDocument()
  expect(await screen.findByText('Skip: localizer / scout')).toBeInTheDocument()
  expect(screen.getAllByText(fmtBytes(1512)).length).toBeGreaterThan(0)
  fireEvent.click(convert)
  fireEvent.click(await screen.findByRole('button', { name: 'Show the result' }, { timeout: 3000 }))
  // the recorded run: its name and folder are the recording day's
  const [run] = await api.listWorkspaceRuns()
  expect(await screen.findByText(`Dataset ${run!.name} is ready.`)).toBeInTheDocument()
  expect(screen.getByText(run!.dataset_dir!)).toBeInTheDocument()
  for (const name of ['View without a project', 'Create project from this', 'Add to project']) expect(screen.getByRole('button', { name })).toBeInTheDocument()
  // cancelling the project dialog keeps the result and its next steps
  fireEvent.click(screen.getByRole('button', { name: 'Create project from this' }))
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'New project' })).getByRole('button', { name: /^Cancel$/ }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New project' })).toBeNull())
  expect(useConverter.getState().open).toBe(true)
  expect(screen.getByRole('button', { name: 'View without a project' })).toBeInTheDocument()
})

test('a dataset name that is taken is said in the settings step (DCM-14, AUD-A2-14)', async () => {
  // the recorded workspace run holds a dataset name
  const [run] = await api.listWorkspaceRuns()
  const name = run!.name
  // a clash is a name taken in the chosen destination folder
  const destination = run!.dataset_dir!.replace(/\/[^/]*$/, '')
  useConverter.getState().show({ source: '/data/dicom/P900', pid: null })
  useConverter.getState().patch({ settings: { ...useConverter.getState().settings, destination } })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ConverterOverlay />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.change(screen.getByDisplayValue(defaultDatasetName()), { target: { value: name } })
  expect(await screen.findByText(`A dataset named ${name} exists; this one will be saved as ${name}-1.`)).toBeInTheDocument()
  expect(screen.getByText(`${destination}/${name}-1`)).toBeInTheDocument()
  act(() => useConverter.getState().patch({ settings: { ...useConverter.getState().settings, destination: '/data/elsewhere' } }))
  expect(screen.queryByText(/exists; this one will be saved/)).toBeNull()
  expect(screen.getByText(`/data/elsewhere/${name}`)).toBeInTheDocument()
})

test('UI-28 shows admitted conversion discovery as folder listing with its folder count', async () => {
  const recorded = await recordedOperation()
  const operation: SourceOperation = {
    ...recorded, project_id: null, purpose: 'convert', status: 'running', stage: 'discovering',
    work_kind: 'inventory', progress_stage: 'admitted', progress: { folders: 3, files: 20 },
    conversion_run_id: null, conversion_run: null, phase_run: null, estimate: null,
  }
  vi.spyOn(api, 'getSourceOperation').mockResolvedValue(operation)
  useConverter.getState().attach(operation.operation_id, true)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  expect(await screen.findByText('Scanning source · 20 so far')).toBeVisible()
  expect(screen.getByTestId('conv-chip')).not.toHaveTextContent('Starting conversion')
})

test('a dry run shows its stages, minimizes to a chip while it works and can be cancelled (UI-25, DCM-06)', async () => {
  const completed = await recordedOperation()
  const pending: SourceOperation = { ...completed, status: 'running', stage: 'planning', work_kind: 'estimate', conversion_run_id: null, conversion_run: null, estimate: null, progress_stage: 'reading', progress: { done: 120, total: 450 }, cleanup_verified: false }
  const est = vi.spyOn(api, 'startSourceOperation').mockResolvedValue(pending)
  const prog = vi.spyOn(api, 'getSourceOperation').mockResolvedValue(pending)
  const stopping = { ...pending, status: 'cancelling' as const }
  const cancel = vi.spyOn(api, 'cancelSourceOperation').mockImplementation(async () => { prog.mockResolvedValue(stopping); return stopping })
  useConverter.getState().show({ source: '/data/dicom/P900', pid: null })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ConverterOverlay />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Analysis' }))
  const progressId = est.mock.calls[0]?.[0].idempotency_key
  expect(progressId).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  expect(await screen.findByText('Reading headers · 120 / 450')).toBeInTheDocument()
  expect(prog).toHaveBeenCalledWith(pending.operation_id)
  // × while it works minimizes (nothing is lost); the chip says where it is
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(useConverter.getState()).toMatchObject({ open: true, minimized: true, working: true })
  const chip = await screen.findByTestId('conv-chip')
  expect(chip).toHaveTextContent('Reading headers · 120 / 450')
  // opening the converter again shows the running window instead of starting over
  useConverter.getState().show({ source: '/data/other', pid: null })
  expect(useConverter.getState()).toMatchObject({ minimized: false, source: '/data/dicom/P900' })
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel analysis' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Yes, cancel' }))
  await waitFor(() => expect(cancel).toHaveBeenCalledWith(pending.operation_id, { expected_revision: pending.revision, expected_attempt: pending.attempt }))
  expect(useConverter.getState().working).toBe(true)
  prog.mockResolvedValue({ ...pending, status: 'cancelled', cleanup_verified: true })
  expect(await screen.findByRole('button', { name: 'Analysis' }, { timeout: 3000 })).toBeInTheDocument()
  expect(useConverter.getState().working).toBe(false)
  vi.restoreAllMocks()
})

test.each([
  ['waiting_for_resources', 'Waiting for resources…'],
  ['cancelling', 'Cancelling…'],
  ['cleanup_pending', 'Stopping…'],
] as const)('keeps %s active until the server confirms completion', async (status, label) => {
  const [run] = await api.listWorkspaceRuns()
  const poll = vi.spyOn(api, 'getWorkspaceRun').mockResolvedValue({ ...run!, status })
  useConverter.getState().close()
  useConverter.getState().show({ source: '/data/dicom/P900', pid: null })
  useConverter.getState().patch({ step: 'run', run: { kind: 'dataset', rid: run!.run_id } })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const rendered = render(
    <QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>,
  )
  try {
    expect(await screen.findByText(label)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Show the result' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Cancel conversion' })).toBeInTheDocument()
    poll.mockResolvedValue({ ...run!, status: 'cancelled' })
    expect(await screen.findByRole('button', { name: 'Show the result' }, { timeout: 2500 })).toBeInTheDocument()
  } finally {
    rendered.unmount()
    qc.clear()
    useConverter.getState().close()
    vi.restoreAllMocks()
  }
})


test('U08 restores import discovery and returns its context to the adapter wizard', async () => {
  const { DEMO_PID } = await import('../../api/mock/server')
  const { useImportWizard } = await import('../../features/import')
  const id = '01JSYNTHDISCOVERY000000000'
  const record = await api.getSourceOperation(id)
  vi.spyOn(api, 'getSourceOperation').mockResolvedValue({ ...record, project_id: DEMO_PID })
  useConverter.getState().attach(id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  await screen.findByRole('dialog', { name: 'Inspect import source' })
  expect(screen.queryByRole('button', { name: 'Analysis' })).not.toBeInTheDocument()
  fireEvent.click(await screen.findByRole('button', { name: 'Continue import' }))
  await waitFor(() => expect(useImportWizard.getState().prefill?.discoveryId).toBe(id))
  expect(useImportWizard.getState().pid).toBe(DEMO_PID)
  expect(useImportWizard.getState().prefill?.alias).toBe('IMAGES')
  useImportWizard.getState().close()
})

test('U02 workspace discovery asks for project creation without allocating one implicitly', async () => {
  const id = '01JSYNTHDISCOVERY000000000'
  const record = await api.getSourceOperation(id)
  vi.spyOn(api, 'getSourceOperation').mockResolvedValue({ ...record, project_id: null })
  const create = vi.spyOn(api, 'createProject')
  const convert = vi.spyOn(api, 'convertSourceOperation')
  useConverter.getState().attach(id)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button', { name: 'Continue import' }))
  const dialog = await screen.findByRole('dialog', { name: 'New project' })
  expect(within(dialog).getByLabelText('Dataset folder')).toHaveValue(record.source)
  expect(create).not.toHaveBeenCalled()
  expect(convert).not.toHaveBeenCalled()
  fireEvent.click(within(dialog).getByRole('button', { name: /^Cancel$/ }))
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New project' })).toBeNull())
  expect(useConverter.getState().open).toBe(true)
  expect(screen.getByRole('button', { name: 'Continue import' })).toBeEnabled()
  expect(create).not.toHaveBeenCalled()
})

describe('discovery progress (UI-25)', () => {
  async function renderScan(patch: Partial<SourceOperation>) {
    const recorded = await recordedOperation()
    const operation: SourceOperation = {
      ...recorded, project_id: null, purpose: 'convert', status: 'running', stage: 'discovering',
      work_kind: 'inventory', progress_stage: 'listing', summary: {}, discovery_eta: null,
      conversion_run_id: null, conversion_run: null, phase_run: null, estimate: null, ...patch,
    }
    vi.spyOn(api, 'getSourceOperation').mockResolvedValue(operation)
    useConverter.getState().attach(operation.operation_id)
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  }

  test('shows an indeterminate counting state before the total is known', async () => {
    await renderScan({ progress_stage: 'counting', progress: { folders: 4, files: 900 } })
    expect(await screen.findByText('Counting files')).toBeVisible()
    expect(screen.queryByText(/Counts update while the scan runs/)).toBeNull()
  })

  test('shows files of total, percent and an ETA range', async () => {
    await renderScan({
      progress: { folders: 5, files: 250, files_total: 1000, folders_total: 20 },
      discovery_eta: { low_s: 4 * 3600, high_s: 6 * 3600, basis: 'recent_rate' },
    })
    expect(await screen.findByText('Scanning source · 250 / 1,000')).toBeVisible()
    expect(screen.getByText('about 4–6 h left')).toBeVisible()
    expect(screen.getAllByRole('progressbar')[0]).toHaveAttribute('aria-valuenow', '25')
  })

  test('shows no ETA when the basis is unknown', async () => {
    await renderScan({
      progress: { folders: 5, files: 250, files_total: 1000, folders_total: 20 },
      discovery_eta: { low_s: null, high_s: null, basis: 'unknown' },
    })
    expect(await screen.findByText('Scanning source · 250 / 1,000')).toBeVisible()
    expect(screen.queryByText(/left$/)).toBeNull()
  })

  test('warns when the inventory is projected to be near its limit', async () => {
    await renderScan({
      progress: { folders: 5, files: 250, files_total: 1000, folders_total: 20 },
      summary: { inventory_projection: { projected_bytes: 3e9, cap_bytes: 2e9, warning: true } },
    })
    // the suggested dataset name is today's, so a same-day recording adds its own "name is taken" note
    const note = (await screen.findAllByRole('note')).find((n) => n.textContent?.includes(`about ${fmtBytes(3e9)}`))
    expect(note).toHaveTextContent(fmtBytes(2e9))
  })

  test('keeps the plain counters and the provisional note without a total', async () => {
    await renderScan({ progress: { folders: 3, files: 20 } })
    expect(await screen.findByText(/Counts update while the scan runs/)).toBeVisible()
    expect(screen.queryByText(/ \/ /)).toBeNull()
  })
})

describe('UI-25 batch conversion (DCM-23)', () => {
  const batchPlan = (patch: Partial<SourceBatchPlan> = {}): SourceBatchPlan => ({
    plan_id: 'plan1', source: '/data/source', name: 'ds', batch_size: 40, auto: false, status: 'pending', cursor: 0, counting: 'counting', revision: 1,
    created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', warnings: [], eta: { low_s: null, high_s: null, basis: 'unknown' },
    batches: [
      { index: 0, name: 'ds-b01', folder_count: 40, files_total: null, operation_id: null, status: 'pending', dataset: null, approved: false, error: null, patients: null },
      { index: 1, name: 'ds-b02', folder_count: 7, files_total: null, operation_id: null, status: 'pending', dataset: null, approved: false, error: null, patients: null },
    ],
    ...patch,
  })
  const renderOverlay = (taskList?: TaskList) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    if (taskList) qc.setQueryData(keys.tasks(), taskList)
    return render(<QueryClientProvider client={qc}><MemoryRouter><ConverterOverlay /></MemoryRouter></QueryClientProvider>)
  }

  test('batch previews retain the selected compute profile', async () => {
    const create = vi.spyOn(api, 'createSourceBatchPlan').mockResolvedValue(batchPlan())
    useConverter.getState().show({ source: '/data/source' })
    renderOverlay(taskCatalog(['', 'cpu']))
    fireEvent.change(await screen.findByLabelText('Where to run'), { target: { value: 'cpu' } })
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Convert in batches' }))
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
      settings: { target_profile: 'generic', phase_analyzer: true, anonymize: 'none', compute_profile: 'cpu' },
    })))
  })

  test('the batch toggle creates a plan and previews batches while files are counted', async () => {
    const create = vi.spyOn(api, 'createSourceBatchPlan').mockResolvedValue(batchPlan())
    vi.spyOn(api, 'getSourceBatchPlan').mockResolvedValue(batchPlan())
    useConverter.getState().show({ source: '/data/source' })
    renderOverlay()
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Convert in batches' }))
    expect(await screen.findByRole('spinbutton', { name: 'Patients per batch' })).toHaveValue('40')
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ path: '/data/source', batch_size: 40, auto: false })))
    const preview = await screen.findByTestId('batch-preview')
    expect(within(preview).getByText('ds-b01')).toBeVisible()
    expect(within(preview).getByText('40')).toBeVisible()
    expect(within(preview).getAllByText('Counting files…').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Analysis' })).toBeNull()
  })

  test('changing the batch size marks the preview stale until it is updated', async () => {
    const create = vi.spyOn(api, 'createSourceBatchPlan').mockResolvedValue(batchPlan({ counting: 'done' }))
    vi.spyOn(api, 'getSourceBatchPlan').mockResolvedValue(batchPlan({ counting: 'done' }))
    vi.spyOn(api, 'controlSourceBatchPlan').mockResolvedValue(batchPlan({ status: 'cancelled' }))
    useConverter.getState().show({ source: '/data/source' })
    renderOverlay()
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Convert in batches' }))
    await screen.findByRole('button', { name: 'Review batches' })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Patients per batch' }), { target: { value: '20' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Update batches' }))
    await waitFor(() => expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ batch_size: 20 })))
  })

  test('reviewing the preview opens the board, which a persisted plan id restores', async () => {
    vi.spyOn(api, 'createSourceBatchPlan').mockResolvedValue(batchPlan({ counting: 'done' }))
    vi.spyOn(api, 'getSourceBatchPlan').mockResolvedValue(batchPlan({ counting: 'done' }))
    useConverter.getState().show({ source: '/data/source' })
    const first = renderOverlay()
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Convert in batches' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Review batches' }))
    expect(await screen.findByTestId('batch-board')).toBeVisible()
    expect(useConverter.getState().batchPlanId).toBe('plan1')
    first.unmount()
    useConverter.getState().close()
    expect(useConverter.getState().batchPlanId).toBe('plan1')
    useConverter.getState().show()
    renderOverlay()
    expect(await screen.findByTestId('batch-board')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Start' })).toBeVisible()
    useConverter.setState({ batchPlanId: null })
  })

  test('a batch conversion leads back to its board', async () => {
    const recorded = await recordedOperation()
    vi.spyOn(api, 'getSourceOperation').mockResolvedValue(recorded)
    vi.spyOn(api, 'listSourceBatchPlans').mockResolvedValue([batchPlan({ status: 'running', batches: [{ ...batchPlan().batches[0]!, status: 'converting', operation_id: recorded.operation_id }] })])
    vi.spyOn(api, 'getSourceBatchPlan').mockResolvedValue(batchPlan({ status: 'running' }))
    useConverter.getState().attach(recorded.operation_id)
    renderOverlay()
    expect(await screen.findByText('ds-b01 · plan ds')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Back to batches' }))
    expect(await screen.findByTestId('batch-board')).toBeVisible()
    useConverter.setState({ batchPlanId: null })
  })

  test('an operation that no longer exists does not leave the window waiting', async () => {
    vi.spyOn(api, 'getSourceOperation').mockRejectedValue(new ProblemError(404, 'not-found', 'Not found', 'Unknown source operation'))
    useConverter.getState().attach('01JSYNTHGONE0000000000000')
    renderOverlay()
    expect(await screen.findByText('Unknown source operation')).toBeVisible()
    expect(screen.queryByText('Connecting…')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel analysis' })).toBeNull()
    expect(useConverter.getState().working).toBe(false)
  })

  test('the size warning offers batches and switches the window to them', async () => {
    const recorded = await recordedOperation()
    const operation: SourceOperation = {
      ...recorded, project_id: null, purpose: 'convert', status: 'running', stage: 'discovering', work_kind: 'inventory', progress_stage: 'listing',
      progress: { folders: 5, files: 250, files_total: 1000, folders_total: 20 }, summary: { inventory_projection: { projected_bytes: 3e9, cap_bytes: 2e9, warning: true } },
      conversion_run_id: null, conversion_run: null, phase_run: null, estimate: null,
    }
    vi.spyOn(api, 'getSourceOperation').mockResolvedValue(operation)
    const cancel = vi.spyOn(api, 'cancelSourceOperation').mockResolvedValue({ ...operation, status: 'cancelled' })
    const create = vi.spyOn(api, 'createSourceBatchPlan').mockResolvedValue(batchPlan())
    vi.spyOn(api, 'getSourceBatchPlan').mockResolvedValue(batchPlan())
    useConverter.getState().attach(operation.operation_id)
    renderOverlay()
    fireEvent.click(await screen.findByRole('button', { name: 'Convert in batches' }))
    await waitFor(() => expect(cancel).toHaveBeenCalled())
    await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ path: operation.source })))
    expect(await screen.findByTestId('batch-preview')).toBeVisible()
    expect(useConverter.getState().batchMode).toBe(true)
  })

  test('offers batches after the inventory limit error', async () => {
    const recorded = await recordedOperation()
    vi.spyOn(api, 'getSourceOperation').mockResolvedValue({
      ...recorded, project_id: null, purpose: 'convert', status: 'completed_with_errors', stage: 'planning', work_kind: 'estimate',
      summary: { limit_reason: 'inventory_bytes' }, error: 'Inventory reached its cap.', conversion_run_id: null, conversion_run: null, phase_run: null, estimate: null,
    })
    useConverter.getState().attach(recorded.operation_id)
    renderOverlay()
    expect(await screen.findByRole('button', { name: 'Convert in batches' })).toBeVisible()
  })
})

// @vitest-environment jsdom
// UI-13 (first-load skeleton) and UI-16 (motion): one status with a hidden "Loading…" label,
// decorative shapes at the real row heights, static, shown after a 150 ms delay unless it replaces
// a skeleton already on screen.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { StrictMode, Suspense, lazy, type ReactElement } from 'react'

import { Skeleton } from './Skeleton'

// The skeleton remembers recently gone ones across tests, so each test's fake clock starts after
// the previous test's
const items = (status: HTMLElement) => status.querySelectorAll('.skeleton-item')

test('a status named "Loading…" whose shapes are hidden from assistive technology', () => {
  render(<Skeleton />)
  const status = screen.getByRole('status', { name: 'Loading…' })
  expect(screen.getByText('Loading…')).toHaveClass('visually-hidden')
  expect(items(status)).toHaveLength(3)
  for (const item of items(status)) expect(item).toHaveAttribute('aria-hidden', 'true')
  expect(status).toHaveAttribute('data-variant', 'rows')
  expect(status).toHaveAttribute('data-row', 'row')
})

test.each([
  ['row', 1, 0],
  ['thumb', 2, 1],
  ['row2', 2, 0],
  ['action', 1, 0],
  ['table', 1, 0],
  ['table-badge', 1, 0],
] as const)('rows of kind %s: count rows, each with %i bars and %i thumbs', (row, bars, thumbs) => {
  render(<Skeleton row={row} count={5} />)
  const status = screen.getByRole('status')
  expect(status).toHaveAttribute('data-row', row)
  expect(items(status)).toHaveLength(5)
  for (const item of items(status)) {
    expect(item.querySelectorAll('.skeleton-bar:not(.skeleton-thumb)')).toHaveLength(bars)
    expect(item.querySelectorAll('.skeleton-thumb')).toHaveLength(thumbs)
  }
})

test('a header bar above the rows when asked, and always above table rows', () => {
  const head = (status: HTMLElement) => status.querySelectorAll('.skeleton-head')
  const { unmount } = render(<Skeleton />)
  expect(head(screen.getByRole('status'))).toHaveLength(0)
  unmount()
  const header = render(<Skeleton header row="row2" />)
  expect(head(screen.getByRole('status'))).toHaveLength(1)
  expect(items(screen.getByRole('status'))).toHaveLength(3)
  header.unmount()
  const table = render(<Skeleton row="table" />)
  expect(head(screen.getByRole('status'))).toHaveLength(1)
  table.unmount()
  render(<Skeleton row="table-badge" />)
  expect(head(screen.getByRole('status'))).toHaveLength(1)
})

test('lines: one bar per line, widths varying; block: a single full-width shape', () => {
  const { unmount } = render(<Skeleton variant="lines" count={4} />)
  const lines = screen.getByRole('status')
  expect(lines).toHaveAttribute('data-variant', 'lines')
  expect(lines).not.toHaveAttribute('data-row')
  expect(items(lines)).toHaveLength(4)
  unmount()

  const props = render(<Skeleton variant="props" count={2} />)
  expect(screen.getByRole('status')).toHaveAttribute('data-variant', 'props')
  expect(items(screen.getByRole('status'))).toHaveLength(2)
  props.unmount()

  render(<Skeleton variant="block" count={4} />)
  const block = screen.getByRole('status')
  expect(block).toHaveAttribute('data-variant', 'block')
  expect(items(block)).toHaveLength(1)
  expect(block.querySelectorAll('.skeleton-bar')).toHaveLength(1)
})

test('decorative: no status and no label, the whole placeholder hidden from assistive technology', () => {
  const { container } = render(<Skeleton decorative count={1} />)
  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.queryByText('Loading…')).toBeNull()
  expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true')
})

test('a skeleton that replaces one already on screen shows without the delay; a first one keeps it', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(1e9)
  // StrictMode's remount of the same skeleton is not a replacement
  const view = render(<StrictMode><Skeleton /></StrictMode>)
  expect(screen.getByRole('status')).not.toHaveAttribute('data-instant')
  now.mockReturnValue(1e9 + 200)
  view.rerender(<StrictMode>{null}</StrictMode>)
  now.mockReturnValue(1e9 + 250)
  view.rerender(<StrictMode><Skeleton variant="lines" /></StrictMode>)
  expect(screen.getByRole('status')).toHaveAttribute('data-instant')
  // shown at once, so on screen: its own replacement is instant too
  now.mockReturnValue(1e9 + 260)
  view.rerender(<StrictMode><Skeleton key="next" /></StrictMode>)
  expect(screen.getByRole('status')).toHaveAttribute('data-instant')
  view.rerender(<StrictMode>{null}</StrictMode>)
  now.mockReturnValue(1e9 + 500)
  view.rerender(<StrictMode><Skeleton /></StrictMode>)
  expect(screen.getByRole('status')).not.toHaveAttribute('data-instant')
  now.mockRestore()
})

test('a skeleton that replaces one not yet shown keeps the delay, so a fast load never flashes', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(2e9)
  const view = render(<Skeleton />)
  now.mockReturnValue(2e9 + 40)
  view.rerender(<Skeleton key="next" variant="lines" />)
  expect(screen.getByRole('status')).not.toHaveAttribute('data-instant')
  now.mockRestore()
})

test('a pane that starts loading as another pane finishes keeps the delay', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(3e9)
  const Panes = ({ a, b }: { a: boolean; b: boolean }) => (
    <>
      <div data-testid="a">{a ? <Skeleton /> : null}</div>
      <div data-testid="b">{b ? <Skeleton /> : null}</div>
    </>
  )
  const view = render(<Panes a b={false} />)
  now.mockReturnValue(3e9 + 300)
  view.rerender(<Panes a={false} b />)
  expect(screen.getByRole('status')).not.toHaveAttribute('data-instant')
  now.mockRestore()
})

test('two panes that swap their skeletons in one render both show the new one at once', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(4e9)
  const Panes = ({ swapped }: { swapped: boolean }) => (
    <>
      <div>{swapped ? <p><Skeleton variant="lines" /></p> : <Skeleton />}</div>
      <div>{swapped ? <p><Skeleton variant="lines" /></p> : <Skeleton />}</div>
    </>
  )
  const view = render(<Panes swapped={false} />)
  now.mockReturnValue(4e9 + 300)
  view.rerender(<Panes swapped />)
  expect(screen.getAllByRole('status').map((s) => s.hasAttribute('data-instant'))).toEqual([true, true])
  now.mockRestore()
})

test('a skeleton replacing one whose whole wrapper went shows at once in the same pane', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(5e9)
  const view = render(<div><section><Skeleton /></section></div>)
  now.mockReturnValue(5e9 + 300)
  view.rerender(<div><p><Skeleton variant="lines" /></p></div>)
  expect(screen.getByRole('status')).toHaveAttribute('data-instant')
  now.mockRestore()
})

test('skeletons that mount together under StrictMode are not replacements of each other', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(6e9)
  const view = render(<Skeleton />)
  now.mockReturnValue(6e9 + 300)
  // both stand in for the placeholder that was on screen
  view.rerender(<StrictMode><Skeleton key="x" variant="lines" /><Skeleton key="y" /></StrictMode>)
  expect(screen.getAllByRole('status').map((s) => s.hasAttribute('data-instant'))).toEqual([true, true])
  cleanup()
  // StrictMode unmounts both before it mounts them again; neither may count the other as replaced
  now.mockReturnValue(7e9)
  render(<StrictMode><Skeleton /><Skeleton variant="lines" /></StrictMode>)
  expect(screen.getAllByRole('status').map((s) => s.hasAttribute('data-instant'))).toEqual([false, false])
  now.mockRestore()
})

test('a lazy view whose own skeleton replaces a Suspense fallback already on screen shows it at once', async () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(8e9)
  let load!: (m: { default: () => ReactElement }) => void
  const View = lazy(() => new Promise<{ default: () => ReactElement }>((r) => { load = r }))
  render(<Suspense fallback={<Skeleton />}><View /></Suspense>)
  expect(screen.getByRole('status')).not.toHaveAttribute('data-instant')
  now.mockReturnValue(8e9 + 200)
  load({ default: () => <Skeleton variant="lines" /> })
  await waitFor(() => expect(screen.getByRole('status')).toHaveAttribute('data-variant', 'lines'))
  expect(screen.getByRole('status')).toHaveAttribute('data-instant')
  vi.restoreAllMocks()
})

test('the stylesheet fades the skeleton in after 150 ms, at once when it replaces another', () => {
  const css = (import.meta.glob('../theme/base.css', { query: '?cssraw', import: 'default', eager: true }) as Record<string, string>)['../theme/base.css'] ?? ''
  expect(css).toMatch(/\.skeleton \{\s*animation: fade-in [^;]* 150ms both;/)
  expect(css).toMatch(/\.skeleton\[data-instant\] \{\s*animation: none;/)
})

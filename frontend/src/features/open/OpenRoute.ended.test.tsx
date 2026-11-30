// @vitest-environment jsdom
// UI-18 (AUD-A1-19): after Close, going back shows the ended session, even when a copy of the
// session is still cached (a slow machine raced a fetch against the close).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { vi } from 'vitest'

import '../../i18n'
import '../../i18n/lazy'
import { api, keys, type ItemRecord } from '../../api'
import OpenRoute from './OpenRoute'

vi.mock('../viewer', () => ({
  CtToolbar: () => null,
  resetDisplay: () => undefined,
  StandaloneViewer: ({ item }: { item: ItemRecord }) => <div data-testid="viewer" data-item={item.item_id} />,
}))

afterEach(() => vi.restoreAllMocks())

function Home() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => void navigate(-1)}>Back</button>
}

test('a closed session stays ended on Back, whatever the cache holds', async () => {
  const opened = await api.openPath('/open-data/images')
  const session = await api.getOpen(opened.sid)
  vi.spyOn(api, 'closeOpen').mockResolvedValue()
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/', `/open/${opened.sid}`]} initialIndex={1}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/open/:sid" element={<OpenRoute />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  expect(await screen.findByTestId('viewer')).toBeInTheDocument()
  const getOpen = vi.spyOn(api, 'getOpen')
  fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true } as never))
  fireEvent.click(await screen.findByRole('button', { name: 'Back' }))
  qc.setQueryData(keys.open(opened.sid), session) // the race: a copy of the session is back
  expect(await screen.findByRole('alert')).toHaveTextContent('This Open session has ended')
  expect(screen.queryByTestId('viewer')).toBeNull()
  expect(getOpen).not.toHaveBeenCalled()
})

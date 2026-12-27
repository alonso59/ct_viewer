// @vitest-environment jsdom
// IMP-12 / UI-15 (AUD-A3-11, AUD-A3-12): a missing thumbnail is a muted CT-set placeholder with a
// tooltip on the inset colour (never a black square, never the "rejected" circle-slash)
import { act, fireEvent, render, screen } from '@testing-library/react'

import '../i18n'
import { api, useConnection } from '../api'
import { SliceThumb } from './SliceThumb'

test('placeholder when there is no thumbnail', () => {
  const { container } = render(<SliceThumb pid="p" itemId={null} size={40} />)
  const thumb = container.querySelector('.thumb')
  expect(thumb).toHaveAttribute('data-empty', 'true')
  expect(screen.getByTitle(/^No thumbnail/)).toBeInTheDocument()
  expect(container.querySelector('.codicon-circle-slash')).toBeNull()
  expect(container.querySelector('svg')).not.toBeNull()
})

test('a scan without a thumbnail gives way to the fallback, and is tried again after a thumbnail job', () => {
  vi.spyOn(api, 'thumbnailUrl').mockImplementation((_, iid) => `/thumb/${iid}`) // the mock serves none
  const { container, rerender } = render(<SliceThumb pid="p" itemId="c.02.complete.-" fallbackId="c.01.complete.-" />)
  const img = () => container.querySelector('img')
  const thumb = container.querySelector('.thumb')
  expect(img()?.src).toContain('c.02.complete.-')
  fireEvent.error(img()!)
  expect(img()?.src).toContain('c.01.complete.-')
  expect(thumb).not.toHaveAttribute('data-empty')
  fireEvent.error(img()!)
  expect(img()).toBeNull()
  expect(thumb).toHaveAttribute('data-empty', 'true')
  act(() => useConnection.getState().bumpThumbs())
  expect(img()?.src).toContain('c.02.complete.-')
  // another scan starts afresh, although this one failed
  fireEvent.error(img()!)
  rerender(<SliceThumb pid="p" itemId="c.03.complete.-" fallbackId="c.01.complete.-" />)
  expect(img()?.src).toContain('c.03.complete.-')
  expect(thumb).not.toHaveAttribute('data-empty')
})

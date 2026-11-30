// @vitest-environment jsdom
// PHS-09: a project's own phase codes are shown as they are; a known code gets its name.
import { render, screen } from '@testing-library/react'

import '../i18n'
import { PhaseChip } from './badges'

test('a phase code without a translation is its own tooltip, never the i18n key', () => {
  render(<><PhaseChip phase="NG" /><PhaseChip phase="NG" onClick={() => {}} /><PhaseChip phase="NC" /></>)
  const [plain, button] = screen.getAllByText('NG')
  expect(plain).toHaveAttribute('title', 'NG')
  expect(button).toHaveAttribute('title', 'NG')
  expect(screen.getByText('NC')).toHaveAttribute('title', 'Non-contrast')
})

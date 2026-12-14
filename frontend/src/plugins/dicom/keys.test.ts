// @vitest-environment jsdom
// FE-11: every conversion state label the converter shows is a real translation key.
import i18n from '../../i18n'
import '../../i18n/lazy'
import { CONV_STATUS } from './OperationProgress'

test('conversion state labels resolve', () => {
  expect(Object.values(CONV_STATUS).filter((k) => !i18n.exists(k))).toEqual([])
})

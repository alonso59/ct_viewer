import { useLayoutEffect, useRef, type UIEvent } from 'react'

/** A hidden element loses its scroll position. For a body kept mounted while hidden: records, while it is
 *  shown, where the body and every scroll container inside it stand, and puts them back when it is shown
 *  again. Returns the body's onScrollCapture handler. */
export function useKeptScroll(shown: boolean) {
  const scrolled = useRef(new Map<Element, number>())
  useLayoutEffect(() => {
    if (!shown) return
    for (const [el, top] of scrolled.current) {
      if (el.isConnected) el.scrollTop = top
      else scrolled.current.delete(el)
    }
  }, [shown])
  return (e: UIEvent) => {
    if (shown && e.target instanceof Element) scrolled.current.set(e.target, e.target.scrollTop)
  }
}

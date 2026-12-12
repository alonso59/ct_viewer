// Axial thumbnail: the served WebP, or a placeholder when there is none (the mock serves none)
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api, useConnection } from '../api'
import { CtIcon } from '../theme'

/** A missing thumbnail (not built yet, no image or not decodable): a muted CT-set placeholder on
 *  the inset colour with a tooltip; real slices stay on the black viewport colour */
function Placeholder() {
  const { t } = useTranslation()
  return (
    <span className="thumb-empty" title={t('explorer.noThumbnail')}>
      <CtIcon name="slice-stack" />
    </span>
  )
}

export function SliceThumb({ pid, itemId, size = 40 }: { pid: string; itemId: string | null; size?: number | string }) {
  const url = itemId ? api.thumbnailUrl(pid, itemId) : null
  const [empty, setEmpty] = useState(false)
  return (
    <span className="thumb" data-empty={!url || empty || undefined} style={{ width: size, height: size }}>
      {url ? <ServedThumb url={url} onEmpty={setEmpty} /> : <Placeholder />}
    </span>
  )
}

/** Thumbnails 404 until the background job made them; a finished thumbnail job retries (epoch) */
function ServedThumb({ url, onEmpty }: { url: string; onEmpty: (empty: boolean) => void }) {
  const epoch = useConnection((s) => s.thumbEpoch)
  const [failed, setFailed] = useState<number | null>(null)
  const isEmpty = failed === epoch
  useEffect(() => {
    onEmpty(isEmpty)
  }, [isEmpty, onEmpty])
  if (isEmpty) return <Placeholder />
  return (
    <img
      key={epoch}
      src={epoch ? `${url}?v=${epoch}` : url}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(epoch)}
    />
  )
}

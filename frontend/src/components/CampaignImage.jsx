import { useState } from 'react'
import { resolveImage } from '../lib/format'

/** Campaign image (http(s):// or ipfs://), with a placeholder if it is missing or fails to load. */
export default function CampaignImage({ uri, title, className = '' }) {
  const src = resolveImage(uri)
  const [failedSrc, setFailedSrc] = useState(null)

  if (!src || failedSrc === src) {
    return (
      <div className={`campaign-image campaign-image--placeholder ${className}`} aria-hidden="true">
        <span>{title?.trim()?.[0]?.toUpperCase() ?? '?'}</span>
      </div>
    )
  }
  return (
    <img
      className={`campaign-image ${className}`}
      src={src}
      alt=""
      loading="lazy"
      onError={() => setFailedSrc(src)}
    />
  )
}

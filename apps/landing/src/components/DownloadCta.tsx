import { ArrowDownToLine, ExternalLink } from 'lucide-react'
import type { ReactNode } from 'react'

import {
  APP_VERSION,
  LEGACY_APP_VERSION,
  nshChecksumUrl,
  nshDownloadUrl,
  nshReleaseUrl,
  releaseUrl,
} from '../site'

type Appearance = 'primary' | 'inverse' | 'header'

type DownloadCtaProps = {
  appearance?: Appearance
  showHint?: boolean
  secondary?: ReactNode
  compact?: boolean
  className?: string
}

function buttonClass(appearance: Appearance): string {
  if (appearance === 'inverse') return 'btn btn--inverse download-btn'
  if (appearance === 'header') return 'header-download'
  return 'btn btn--primary download-btn'
}

export function DownloadCta({
  appearance = 'primary',
  showHint = true,
  secondary,
  compact = false,
  className,
}: DownloadCtaProps) {
  const downloadButton = (
    <a
      className={buttonClass(appearance)}
      href={nshDownloadUrl}
      aria-label={`下载 macOS Apple Silicon 安装包 v${APP_VERSION}`}
    >
      <ArrowDownToLine size={compact ? 15 : 18} aria-hidden />
      {compact ? (
        <span>
          下载<span className="header-download__ver"> v{APP_VERSION}</span>
        </span>
      ) : (
        <span className="download-btn__text">
          <strong>下载 macOS 版</strong>
          <small>Apple Silicon · NSH v{APP_VERSION}</small>
        </span>
      )}
    </a>
  )

  if (compact) {
    return (
      <div
        className={['download-cta download-cta--compact', className]
          .filter(Boolean)
          .join(' ')}
      >
        {downloadButton}
      </div>
    )
  }

  return (
    <div
      className={['download-cta', `download-cta--${appearance}`, className]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="download-cta__row">
        {downloadButton}
        {secondary}
      </div>
      {showHint && (
        <div className="download-cta__meta">
          <a className="meta-link" href={nshReleaseUrl}>
            <span>v{APP_VERSION} 发布说明</span>
            <ExternalLink size={12} aria-hidden />
          </a>
          <span className="meta-sep" aria-hidden="true">
            /
          </span>
          <a className="meta-link" href={nshChecksumUrl}>
            <span>SHA256SUMS.txt</span>
            <ExternalLink size={12} aria-hidden />
          </a>
          <span className="meta-sep" aria-hidden="true">
            /
          </span>
          <a className="meta-link" href={releaseUrl}>
            <span>历史 Electron v{LEGACY_APP_VERSION}</span>
            <ExternalLink size={12} aria-hidden />
          </a>
        </div>
      )}
    </div>
  )
}

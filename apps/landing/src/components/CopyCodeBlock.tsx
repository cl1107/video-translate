import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

type CopyCodeBlockProps = {
  label: string
  code: string
  tone?: 'light' | 'dark'
  className?: string
}

export function CopyCodeBlock({
  label,
  code,
  tone = 'dark',
  className,
}: CopyCodeBlockProps) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
    }
  }, [])

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
      timerRef.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div
      className={['code-block', `code-block--${tone}`, className]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="code-block__head">
        <span className="code-block__label">{label}</span>
        <button
          type="button"
          className="code-block__copy"
          onClick={() => void handleCopy()}
          aria-label={`复制「${label}」命令`}
        >
          {copied ? (
            <>
              <Check size={13} aria-hidden />
              <span>已复制</span>
            </>
          ) : (
            <>
              <Copy size={13} aria-hidden />
              <span>复制</span>
            </>
          )}
        </button>
      </div>
      <pre className="code-block__pre">
        <code>{code}</code>
      </pre>
    </div>
  )
}

import { useEffect, useRef, type ReactNode } from 'react'

type SpotlightSurfaceProps = {
  className?: string
  children: ReactNode
}

/**
 * 遵循 modern-web-guidance interactive-content-reveal：
 * 仅在指针移动时写入 --mouse-x / --mouse-y，使用 ResizeObserver 缓存容器尺寸，
 * 视觉聚光层设置 pointer-events: none，底层内容默认 100% 可见且键盘可达。
 */
export function SpotlightSurface({
  className,
  children,
}: SpotlightSurfaceProps) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return

    let rect = el.getBoundingClientRect()
    const ro = new ResizeObserver(() => {
      rect = el.getBoundingClientRect()
    })
    ro.observe(el)

    const onScroll = () => {
      rect = el.getBoundingClientRect()
    }

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      if (rect.width === 0 || rect.height === 0) return
      const x = ((event.clientX - rect.left) / rect.width) * 100
      const y = ((event.clientY - rect.top) / rect.height) * 100
      el.style.setProperty('--mouse-x', `${x.toFixed(2)}%`)
      el.style.setProperty('--mouse-y', `${y.toFixed(2)}%`)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    el.addEventListener('pointermove', onPointerMove)

    return () => {
      ro.disconnect()
      window.removeEventListener('scroll', onScroll)
      el.removeEventListener('pointermove', onPointerMove)
    }
  }, [])

  return (
    <div
      ref={ref}
      className={['spotlight-surface', className].filter(Boolean).join(' ')}
    >
      <div className="spotlight-reveal-layer" aria-hidden="true" />
      {children}
    </div>
  )
}

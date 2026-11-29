import { Menu, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import appLogo from '../assets/logo-transparent.png'
import { AppLink, useRouter } from '../router'
import { repositoryUrl } from '../site'
import { DownloadCta } from './DownloadCta'

type SiteHeaderProps = {
  /** 首页提供页内章节锚点；文档页提供回首页与跨页链接 */
  variant?: 'home' | 'docs'
}

export function SiteHeader({ variant = 'home' }: SiteHeaderProps) {
  const { route } = useRouter()
  const menuId = useId()
  const headerRef = useRef<HTMLElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLUListElement>(null)
  const [isWide, setIsWide] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    const header = headerRef.current
    const inner = innerRef.current
    const menu = menuRef.current
    if (!header || !inner || !menu) return

    let prevWidth = 0
    let currentlyWide = false
    let rafId = 0

    const syncMenuAttr = (wide: boolean) => {
      const wasOpen =
        menu.matches(':popover-open') ||
        menu.classList.contains(':popover-open')
      if (wide) {
        menu.removeAttribute('popover')
        setMenuOpen(false)
      } else {
        menu.setAttribute('popover', 'auto')
        if (wasOpen) {
          try {
            menu.showPopover()
          } catch {
            // 无原生 popover 支持时忽略
          }
        }
      }
    }

    const measure = (force = false) => {
      const width = header.clientWidth
      if (!force && !currentlyWide && width <= prevWidth) {
        prevWidth = width
        return
      }
      prevWidth = width

      header.classList.add('is-measuring')
      header.classList.add('is-wide')
      const fits = inner.scrollWidth <= inner.clientWidth + 1
      header.classList.toggle('is-wide', fits)
      currentlyWide = fits
      setIsWide(fits)
      syncMenuAttr(fits)

      window.cancelAnimationFrame(rafId)
      rafId = window.requestAnimationFrame(() => {
        header.classList.remove('is-measuring')
      })
    }

    const onToggle = (event: Event) => {
      const toggleEvent = event as ToggleEvent
      setMenuOpen(toggleEvent.newState === 'open')
    }

    menu.addEventListener('toggle', onToggle)
    measure(true)

    const ro = new ResizeObserver(() => measure(false))
    ro.observe(header)
    ro.observe(menu)

    return () => {
      window.cancelAnimationFrame(rafId)
      menu.removeEventListener('toggle', onToggle)
      ro.disconnect()
    }
  }, [variant])

  const closeMobileMenu = () => {
    const menu = menuRef.current
    if (!menu || isWide) return
    try {
      if (menu.matches(':popover-open')) {
        menu.hidePopover()
      }
    } catch {
      // 兜底忽略
    }
  }

  return (
    <header
      ref={headerRef}
      className={isWide ? 'site-header is-wide' : 'site-header'}
    >
      <div ref={innerRef} className="site-header__inner">
        <AppLink
          className="brand"
          to="/"
          aria-label="视频翻译助手首页"
          onClick={closeMobileMenu}
        >
          <span className="brand__mark-wrap">
            <img
              className="brand__mark"
              src={appLogo}
              alt=""
              width={32}
              height={32}
              draggable={false}
            />
          </span>
          <span className="brand__name">视频翻译助手</span>
          <span className="brand__tag">NSH</span>
        </AppLink>

        <nav className="site-nav" aria-label="主导航">
          <button
            className="menu-button"
            type="button"
            popoverTarget={menuId}
            popoverTargetAction="toggle"
            aria-controls={menuId}
            aria-expanded={menuOpen}
          >
            {menuOpen ? (
              <X size={16} aria-hidden />
            ) : (
              <Menu size={16} aria-hidden />
            )}
            <span>导航</span>
          </button>

          <ul
            ref={menuRef}
            id={menuId}
            className="site-menu"
            {...({ popover: isWide ? undefined : 'auto' } as Record<
              string,
              unknown
            >)}
          >
            {variant === 'home' ? (
              <>
                <li>
                  <a href="#architecture" onClick={closeMobileMenu}>
                    原生架构
                  </a>
                </li>
                <li>
                  <a href="#workflow" onClick={closeMobileMenu}>
                    双工作流
                  </a>
                </li>
                <li>
                  <a href="#capabilities" onClick={closeMobileMenu}>
                    校对与边界
                  </a>
                </li>
              </>
            ) : (
              <li>
                <AppLink to="/" onClick={closeMobileMenu}>
                  首页
                </AppLink>
              </li>
            )}
            <li>
              <AppLink
                to="/docs"
                aria-current={route === 'docs' ? 'page' : undefined}
                onClick={closeMobileMenu}
              >
                安装与文档
              </AppLink>
            </li>
            <li>
              <a
                href={repositoryUrl}
                target="_blank"
                rel="noreferrer"
                onClick={closeMobileMenu}
              >
                GitHub
              </a>
            </li>
          </ul>
        </nav>

        <div className="site-header__actions">
          <DownloadCta appearance="header" compact showHint={false} />
        </div>
      </div>
      <div className="scroll-progress-bar" aria-hidden="true" />
    </header>
  )
}

import appLogo from '../assets/logo-transparent.png'
import { AppLink } from '../router'
import { APP_VERSION, nshReleaseUrl, releaseUrl, repositoryUrl } from '../site'
import { GithubIcon } from './GithubIcon'

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__brand">
          <AppLink className="brand" to="/">
            <span className="brand__mark-wrap">
              <img
                className="brand__mark"
                src={appLogo}
                alt=""
                width={30}
                height={30}
                draggable={false}
              />
            </span>
            <span className="brand__name">视频翻译助手</span>
          </AppLink>
          <p className="site-footer__summary">
            基于 Longbridge Native Shell 与 Rust
            的本地字幕与文稿工作台。开源、离线优先，遵循 MIT 许可。
          </p>
        </div>

        <div className="site-footer__links">
          <AppLink to="/docs">安装与文档</AppLink>
          <a href={nshReleaseUrl}>v{APP_VERSION} 发布页</a>
          <a href={releaseUrl}>历史 Electron 版本</a>
          <a
            className="site-footer__github"
            href={repositoryUrl}
            aria-label="GitHub 仓库"
          >
            <GithubIcon size={17} />
            <span>GitHub</span>
          </a>
        </div>
      </div>
    </footer>
  )
}

import {
  BatteryFull,
  Bell,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  RotateCcw,
  Settings2,
  Signal,
  Wifi,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { useRef } from 'react'
import { BrandMark } from '../../components/ui/BrandMark'
import type { WorkspaceMode } from '../../core/v01Types'
import type {
  ActiveSheetId,
  AreaId,
  ResolvedTheme,
  ThemeMode,
  ViewportMode,
} from '../navigation'
import { NAV_AREAS } from '../navigation'
import { DesktopSidebar } from './DesktopSidebar'
import { SplitGlassNav } from './SplitGlassNav'
import { StudioToolbar } from './StudioToolbar'

interface AppShellProps {
  activeArea: AreaId
  viewportMode: ViewportMode
  resolvedTheme: ResolvedTheme
  workspaceMode: WorkspaceMode
  hasUrgentNotifications: boolean
  sidebarCollapsed: boolean
  privacyHidden: boolean
  backgroundShieldActive: boolean
  toastMessage: string | null
  onSelectArea: (area: AreaId) => void
  onChangeViewport: (mode: ViewportMode) => void
  onChangeTheme: (mode: ThemeMode) => void
  onChangeWorkspaceMode: (mode: WorkspaceMode) => void
  onResetSession: () => void
  onToggleSidebar: () => void
  onTogglePrivacy: () => void
  onOpenQuickTx: () => void
  onOpenSheet: (sheet: Exclude<ActiveSheetId, null>) => void
  children: ReactNode
  sheets?: ReactNode
}

export function AppShell({
  activeArea,
  viewportMode,
  resolvedTheme,
  workspaceMode,
  hasUrgentNotifications,
  sidebarCollapsed,
  privacyHidden,
  backgroundShieldActive,
  toastMessage,
  onSelectArea,
  onChangeViewport,
  onChangeTheme,
  onChangeWorkspaceMode,
  onResetSession,
  onToggleSidebar,
  onTogglePrivacy,
  onOpenQuickTx,
  onOpenSheet,
  children,
  sheets,
}: AppShellProps) {
  const scrollRef = useRef<HTMLElement | null>(null)
  const currentAreaConfig =
    NAV_AREAS.find((item) => item.id === activeArea) ?? NAV_AREAS[0]

  const handleSelectArea = (next: AreaId) => {
    onSelectArea(next)
    scrollRef.current?.scrollTo?.({ top: 0 })
    if (viewportMode === 'desktop' && typeof window.scrollTo === 'function') {
      window.scrollTo({ top: 0 })
    }
  }

  const toolbarElement = (
    <StudioToolbar
      viewportMode={viewportMode}
      resolvedTheme={resolvedTheme}
      workspaceMode={workspaceMode}
      onChangeViewport={onChangeViewport}
      onChangeTheme={onChangeTheme}
      onChangeWorkspaceMode={onChangeWorkspaceMode}
      onResetSession={onResetSession}
    />
  )

  return (
    <div className="studio-stage" data-viewport={viewportMode}>
      {viewportMode === 'phone' ? toolbarElement : null}

      <div className="phone-viewport">
        {viewportMode === 'desktop' ? (
          <DesktopSidebar
            activeArea={activeArea}
            collapsed={sidebarCollapsed}
            onSelectArea={handleSelectArea}
            onToggleCollapse={onToggleSidebar}
            onOpenQuickTransaction={onOpenQuickTx}
          />
        ) : null}

        <div
          className={
            viewportMode === 'desktop'
              ? 'desktop-main-wrap'
              : 'app-shell__main-column'
          }
        >
          {viewportMode === 'phone' ? (
            <div className="phone-status-bar" aria-hidden="true">
              <span>09:41</span>
              <span className="phone-status-bar__island" />
              <span className="phone-status-bar__icons">
                <Signal size={13} strokeWidth={2.3} />
                <Wifi size={13} strokeWidth={2.3} />
                <BatteryFull size={15} strokeWidth={2.2} />
              </span>
            </div>
          ) : null}

          <header className="native-appbar">
            <div className="native-appbar__left">
              <span className="native-appbar__mobile-brand">
                <BrandMark size="md" id="mobile-brand-mark" />
              </span>
              <span className="desktop-context-heading">
                {currentAreaConfig.label}
              </span>
            </div>

            <div className="native-appbar__right">
              {viewportMode === 'desktop' ? toolbarElement : null}

              <div
                className="native-appbar__actions"
                role="toolbar"
                aria-label="Controles rápidos"
              >
                <button
                  id="topbar-privacy-btn"
                  type="button"
                  className="native-circle-btn"
                  data-active={String(privacyHidden)}
                  aria-pressed={privacyHidden}
                  aria-label={
                    privacyHidden
                      ? 'Mostrar valores sensíveis'
                      : 'Ocultar valores sensíveis'
                  }
                  onClick={onTogglePrivacy}
                >
                  {privacyHidden ? (
                    <EyeOff size={18} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <Eye size={18} strokeWidth={2} aria-hidden="true" />
                  )}
                </button>

                <button
                  id="topbar-notifications-btn"
                  type="button"
                  className="native-circle-btn"
                  aria-label="Central de notificações"
                  onClick={() => onOpenSheet('notifications')}
                >
                  <Bell size={18} strokeWidth={2} aria-hidden="true" />
                  {hasUrgentNotifications ? (
                    <span className="notif-dot" aria-hidden="true" />
                  ) : null}
                </button>

                <button
                  id="topbar-settings-btn"
                  type="button"
                  className="native-circle-btn"
                  aria-label="Configurações e aparência"
                  onClick={() => onOpenSheet('settings')}
                >
                  <Settings2 size={18} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>
          </header>

          {toastMessage ? (
            <div className="native-toast" role="status">
              <CheckCircle2 size={17} color="#34D399" aria-hidden="true" />
              <span>{toastMessage}</span>
            </div>
          ) : null}

          <main
            ref={scrollRef}
            id="main-content"
            className="phone-scroll-area"
            tabIndex={-1}
          >
            {/* Unmistakable Workspace Separation Indicator (Demo vs User Temporary Session) */}
            <div
              id="workspace-mode-banner"
              className={`workspace-banner ${workspaceMode === 'demo' ? 'workspace-banner--demo' : ''}`.trim()}
              role="region"
              aria-label="Modo de dados ativo"
            >
              <span className="workspace-banner__left">
                <span
                  className={`workspace-banner__dot ${workspaceMode === 'user' ? 'workspace-banner__dot--user' : ''}`.trim()}
                  aria-hidden="true"
                />
                <span>
                  {workspaceMode === 'demo'
                    ? 'Dados demonstrativos · Memória'
                    : 'Minha sessão (temporária) · Memória'}
                </span>
              </span>

              <div className="workspace-banner__actions">
                <button
                  id="banner-switch-mode-btn"
                  type="button"
                  className="workspace-mini-btn"
                  onClick={() =>
                    onChangeWorkspaceMode(
                      workspaceMode === 'demo' ? 'user' : 'demo',
                    )
                  }
                >
                  {workspaceMode === 'demo'
                    ? 'Usar minha sessão'
                    : 'Ver demonstrativos'}
                </button>
                <button
                  id="banner-reset-btn"
                  type="button"
                  className="workspace-mini-btn"
                  onClick={onResetSession}
                  aria-label="Reiniciar dados da sessão"
                  title="Reiniciar dados da sessão"
                >
                  <RotateCcw size={12} aria-hidden="true" />
                  <span>Reiniciar</span>
                </button>
              </div>
            </div>

            {children}
          </main>
        </div>

        <SplitGlassNav
          activeArea={activeArea}
          onSelectArea={handleSelectArea}
          onOpenQuickAdd={onOpenQuickTx}
        />

        <div className="phone-home-indicator" aria-hidden="true">
          <span />
        </div>

        {sheets}

        {backgroundShieldActive ? (
          <div className="app-privacy-shield" aria-hidden="true">
            <Lock size={24} />
            <BrandMark size="lg" />
            <p className="field__hint">Conteúdo protegido em segundo plano</p>
          </div>
        ) : null}
      </div>
    </div>
  )
}

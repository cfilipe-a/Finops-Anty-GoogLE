import { Database, Monitor, Moon, RotateCcw, Smartphone, Sun, User } from 'lucide-react'
import type { WorkspaceMode } from '../../core/v01Types'
import type { ResolvedTheme, ThemeMode, ViewportMode } from '../navigation'

interface StudioToolbarProps {
  viewportMode: ViewportMode
  resolvedTheme: ResolvedTheme
  workspaceMode: WorkspaceMode
  onChangeViewport: (mode: ViewportMode) => void
  onChangeTheme: (mode: ThemeMode) => void
  onChangeWorkspaceMode: (mode: WorkspaceMode) => void
  onResetSession: () => void
}

export function StudioToolbar({
  viewportMode,
  resolvedTheme,
  workspaceMode,
  onChangeViewport,
  onChangeTheme,
  onChangeWorkspaceMode,
  onResetSession,
}: StudioToolbarProps) {
  return (
    <div
      className="studio-toolbar"
      role="toolbar"
      aria-label="Controles de visualização e sessão"
    >
      <button
        id="studio-viewport-phone"
        type="button"
        className="studio-pill-btn"
        data-active={String(viewportMode === 'phone')}
        onClick={() => onChangeViewport('phone')}
      >
        <Smartphone size={14} aria-hidden="true" />
        <span>Celular</span>
      </button>
      <button
        id="studio-viewport-desktop"
        type="button"
        className="studio-pill-btn"
        data-active={String(viewportMode === 'desktop')}
        onClick={() => onChangeViewport('desktop')}
      >
        <Monitor size={14} aria-hidden="true" />
        <span>Desktop</span>
      </button>

      <span className="studio-divider" aria-hidden="true" />

      <button
        id="studio-mode-demo"
        type="button"
        className="studio-pill-btn"
        data-active={String(workspaceMode === 'demo')}
        onClick={() => onChangeWorkspaceMode('demo')}
      >
        <Database size={14} aria-hidden="true" />
        <span>Demonstrativo</span>
      </button>
      <button
        id="studio-mode-user"
        type="button"
        className="studio-pill-btn"
        data-active={String(workspaceMode === 'user')}
        onClick={() => onChangeWorkspaceMode('user')}
      >
        <User size={14} aria-hidden="true" />
        <span>Minha sessão</span>
      </button>

      <span className="studio-divider" aria-hidden="true" />

      <button
        id="studio-theme-toggle"
        type="button"
        className="studio-pill-btn"
        onClick={() =>
          onChangeTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
        }
      >
        {resolvedTheme === 'dark' ? (
          <>
            <Sun size={14} aria-hidden="true" />
            <span>Claro</span>
          </>
        ) : (
          <>
            <Moon size={14} aria-hidden="true" />
            <span>Escuro</span>
          </>
        )}
      </button>

      <button
        id="studio-reset-session"
        type="button"
        className="studio-pill-btn"
        onClick={onResetSession}
        title="Limpar e reiniciar sessão em memória"
        aria-label="Limpar e reiniciar sessão"
      >
        <RotateCcw size={14} aria-hidden="true" />
      </button>
    </div>
  )
}

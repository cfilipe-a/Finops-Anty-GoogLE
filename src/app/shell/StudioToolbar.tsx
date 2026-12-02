import { Monitor, Moon, Smartphone, Sun } from 'lucide-react'
import type { ResolvedTheme, ThemeMode, ViewportMode } from '../navigation'

interface StudioToolbarProps {
  viewportMode: ViewportMode
  resolvedTheme: ResolvedTheme
  onChangeViewport: (mode: ViewportMode) => void
  onChangeTheme: (mode: ThemeMode) => void
}

export function StudioToolbar({
  viewportMode,
  resolvedTheme,
  onChangeViewport,
  onChangeTheme,
}: StudioToolbarProps) {
  return (
    <div className="studio-toolbar" role="toolbar" aria-label="Controles de visualização">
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
    </div>
  )
}

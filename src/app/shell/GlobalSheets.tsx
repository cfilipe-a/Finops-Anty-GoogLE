import { Bell, Monitor, Moon, Sun } from 'lucide-react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { EmptyState } from '../../components/ui/EmptyState'
import { PrototypeNotice } from '../../components/ui/PrototypeNotice'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import type {
  ActiveSheetId,
  ResolvedTheme,
  ThemeMode,
  ViewportMode,
} from '../navigation'

interface GlobalSheetsProps {
  activeSheet: ActiveSheetId
  themeMode: ThemeMode
  resolvedTheme: ResolvedTheme
  viewportMode: ViewportMode
  privacyHidden: boolean
  reducedEffects: boolean
  onClose: () => void
  onChangeThemeMode: (mode: ThemeMode) => void
  onChangeViewportMode: (mode: ViewportMode) => void
  onTogglePrivacy: () => void
  onToggleReducedEffects: () => void
}

const THEME_OPTIONS = [
  { value: 'light', label: 'Claro', icon: <Sun size={14} aria-hidden="true" /> },
  { value: 'dark', label: 'Escuro', icon: <Moon size={14} aria-hidden="true" /> },
  { value: 'auto', label: 'Auto', icon: <Monitor size={14} aria-hidden="true" /> },
] as const

export function GlobalSheets({
  activeSheet,
  themeMode,
  resolvedTheme,
  viewportMode,
  privacyHidden,
  reducedEffects,
  onClose,
  onChangeThemeMode,
  onChangeViewportMode,
  onTogglePrivacy,
  onToggleReducedEffects,
}: GlobalSheetsProps) {
  return (
    <>
      <AdaptiveSheet
        id="settings-sheet"
        open={activeSheet === 'settings'}
        title="Ajustes do App"
        subtitle={`Aparência ativa: ${resolvedTheme === 'dark' ? 'Azul Profundo' : 'Claro'}`}
        onClose={onClose}
      >
        <div className="settings-group">
          <span className="settings-group__title">Tema</span>
          <SegmentedControl
            id="theme-mode-selector"
            ariaLabel="Selecionar tema da interface"
            options={THEME_OPTIONS}
            value={themeMode}
            onChange={onChangeThemeMode}
          />
        </div>

        <div className="settings-group">
          <span className="settings-group__title">Privacidade e Desempenho</span>

          <div className="setting-row">
            <div className="setting-row__info">
              <span className="setting-row__label">Ocultar saldos e valores</span>
              <span className="setting-row__desc">
                Mascara valores sensíveis na interface e ao alternar apps.
              </span>
            </div>
            <button
              id="settings-privacy-switch"
              type="button"
              role="switch"
              aria-checked={privacyHidden}
              aria-label="Ocultar saldos e valores"
              className="toggle-switch"
              onClick={onTogglePrivacy}
            >
              <span className="toggle-switch__thumb" aria-hidden="true" />
            </button>
          </div>

          <div className="setting-row">
            <div className="setting-row__info">
              <span className="setting-row__label">Modo leve (sem blur)</span>
              <span className="setting-row__desc">
                Fallback de alto desempenho para aparelhos de entrada.
              </span>
            </div>
            <button
              id="settings-reduced-effects-switch"
              type="button"
              role="switch"
              aria-checked={reducedEffects}
              aria-label="Ativar modo leve sem blur"
              className="toggle-switch"
              onClick={onToggleReducedEffects}
            >
              <span className="toggle-switch__thumb" aria-hidden="true" />
            </button>
          </div>

          <div className="desktop-only-setting">
            <SegmentedControl
              id="viewport-mode-selector"
              ariaLabel="Formato de visualização em telas grandes"
              options={[
                { value: 'phone', label: 'Chassi Mobile' },
                { value: 'desktop', label: 'Tela Expandida' },
              ]}
              value={viewportMode}
              onChange={onChangeViewportMode}
            />
          </div>
        </div>

        <PrototypeNotice />
      </AdaptiveSheet>

      <AdaptiveSheet
        id="notifications-sheet"
        open={activeSheet === 'notifications'}
        title="Notificações"
        subtitle="Lembretes de compromissos e faturas"
        onClose={onClose}
      >
        <EmptyState
          id="notifications-empty-state"
          icon={Bell}
          title="Nenhuma notificação"
          description="Alertas de vencimento (3 dias antes e no dia) e avisos de projeção aparecerão aqui quando houver registros reais cadastrados."
        />
      </AdaptiveSheet>
    </>
  )
}

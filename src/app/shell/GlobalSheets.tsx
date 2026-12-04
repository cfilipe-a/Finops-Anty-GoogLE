import {
  Bell,
  CalendarClock,
  Monitor,
  Moon,
  RotateCcw,
  Sun,
} from 'lucide-react'
import { AdaptiveSheet } from '../../components/ui/AdaptiveSheet'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { PrototypeNotice } from '../../components/ui/PrototypeNotice'
import { SegmentedControl } from '../../components/ui/SegmentedControl'
import { formatBRL, formatShortDatePtBR } from '../../utils/formatCurrency'
import type {
  ActiveSheetId,
  ResolvedTheme,
  ThemeMode,
  ViewportMode,
} from '../navigation'

type WorkspaceMode = 'demo' | 'user'

interface GlobalCommitmentItem {
  readonly id: string
  readonly sourceId: string
  readonly sourceType: 'expense' | 'invoice' | 'recurrence'
  readonly title: string
  readonly subtitle: string
  readonly date: string
  readonly amountCents: number
  readonly remainingCents: number
  readonly isPartial: boolean
  readonly isOverdue: boolean
  readonly isUrgent: boolean
}

interface GlobalSheetsProps {
  activeSheet: ActiveSheetId
  themeMode: ThemeMode
  resolvedTheme: ResolvedTheme
  viewportMode: ViewportMode
  workspaceMode: WorkspaceMode
  privacyHidden: boolean
  reducedEffects: boolean
  commitments: readonly GlobalCommitmentItem[]
  onClose: () => void
  onChangeThemeMode: (mode: ThemeMode) => void
  onChangeViewportMode: (mode: ViewportMode) => void
  onChangeWorkspaceMode: (mode: WorkspaceMode) => void
  onResetSession: () => void
  onTogglePrivacy: () => void
  onToggleReducedEffects: () => void
  onSelectCommitment?: (commitment: GlobalCommitmentItem) => void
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
  workspaceMode,
  privacyHidden,
  reducedEffects,
  commitments,
  onClose,
  onChangeThemeMode,
  onChangeViewportMode,
  onChangeWorkspaceMode,
  onResetSession,
  onTogglePrivacy,
  onToggleReducedEffects,
  onSelectCommitment,
}: GlobalSheetsProps) {
  return (
    <>
      <AdaptiveSheet
        id="settings-sheet"
        open={activeSheet === 'settings'}
        title="Ajustes do App"
        subtitle={`Fase V0.1 · ${workspaceMode === 'demo' ? 'Demonstrativo' : 'Minha sessão'} · ${resolvedTheme === 'dark' ? 'Escuro' : 'Claro'}`}
        onClose={onClose}
      >
        <div className="settings-group">
          <span className="settings-group__title">
            Base de dados da sessão (100% em memória)
          </span>
          <SegmentedControl
            id="workspace-mode-selector"
            ariaLabel="Escolher conjunto de dados em memória"
            options={[
              { value: 'demo', label: 'Dados demonstrativos' },
              { value: 'user', label: 'Minha sessão' },
            ]}
            value={workspaceMode}
            onChange={onChangeWorkspaceMode}
          />
          <p className="field__hint">
            Dados demonstrativos e seus registros próprios ficam isolados em
            memória. Ao recarregar a página, tudo retorna ao estado inicial.
          </p>

          <Button
            id="settings-reset-session-btn"
            variant="secondary"
            fullWidth
            leadingIcon={<RotateCcw size={15} aria-hidden="true" />}
            onClick={() => {
              onResetSession()
              onClose()
            }}
          >
            {workspaceMode === 'demo'
              ? 'Restaurar dados demonstrativos originais'
              : 'Limpar todos os meus registros da sessão'}
          </Button>
        </div>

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

        <PrototypeNotice
          message="Protótipo visual interativo (Fase V0.1): zero persistência (sem Supabase, IndexedDB, localStorage, sessionStorage ou cookies). Recarregar reinicia a sessão."
        />
      </AdaptiveSheet>

      <AdaptiveSheet
        id="notifications-sheet"
        open={activeSheet === 'notifications'}
        title="Notificações"
        subtitle="Compromissos próximos e vencimentos do mês selecionado"
        onClose={onClose}
      >
        {commitments.length === 0 ? (
          <EmptyState
            id="notifications-empty-state"
            icon={Bell}
            title="Nenhuma notificação"
            description="Nenhum vencimento ou compromisso pendente para este período."
          />
        ) : (
          <div className="inset-group">
            {commitments.map((cm) => (
              <button
                key={cm.id}
                type="button"
                className="inset-row"
                onClick={() => {
                  onClose()
                  onSelectCommitment?.(cm)
                }}
              >
                <span
                  className={`inset-row__icon ${cm.isUrgent ? 'inset-row__icon--amber' : ''}`.trim()}
                >
                  <CalendarClock size={18} aria-hidden="true" />
                </span>
                <div className="inset-row__center">
                  <span className="inset-row__title">{cm.title}</span>
                  <span className="inset-row__sub">{cm.subtitle}</span>
                </div>
                <div className="inset-row__right">
                  <span className="inset-row__amount">
                    {formatBRL(cm.remainingCents, privacyHidden)}
                  </span>
                  <span
                    className={`inset-row__tag ${cm.isUrgent ? 'inset-row__tag--urgent' : ''}`.trim()}
                  >
                    {formatShortDatePtBR(cm.date)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </AdaptiveSheet>
    </>
  )
}

import { useEffect, useState } from 'react'
import type {
  ActiveSheetId,
  AreaId,
  ResolvedTheme,
  ThemeMode,
  ViewportMode,
} from './app/navigation'
import { FinancialKeypadSheet } from './app/sheets/FinancialKeypadSheet'
import { AppShell } from './app/shell/AppShell'
import { GlobalSheets } from './app/shell/GlobalSheets'
import { AccountsScreen } from './modules/accounts/AccountsScreen'
import { AnalysisScreen } from './modules/analysis/AnalysisScreen'
import { HomeScreen } from './modules/overview/HomeScreen'
import { PlanningScreen } from './modules/planning/PlanningScreen'
import { TransactionsScreen } from './modules/transactions/TransactionsScreen'
import type { TransactionKind } from './utils/formatCurrency'

function readSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return true
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function App() {
  const [activeArea, setActiveArea] = useState<AreaId>('overview')
  const [themeMode, setThemeMode] = useState<ThemeMode>('dark')
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(
    readSystemPrefersDark,
  )
  const [viewportMode, setViewportMode] = useState<ViewportMode>('phone')
  const [privacyHidden, setPrivacyHidden] = useState(false)
  const [reducedEffects, setReducedEffects] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [activeSheet, setActiveSheet] = useState<ActiveSheetId>(null)
  const [quickTxKind, setQuickTxKind] = useState<TransactionKind>('expense')
  const [monthIndex, setMonthIndex] = useState(2)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [backgroundShieldActive, setBackgroundShieldActive] = useState(false)

  const resolvedTheme: ResolvedTheme =
    themeMode === 'auto'
      ? systemPrefersDark
        ? 'dark'
        : 'light'
      : themeMode

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) {
      return
    }
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const handleChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches)
    }

    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.dataset.theme = resolvedTheme
    root.dataset.reducedEffects = String(reducedEffects)

    const themeMeta = document.querySelector('meta[name="theme-color"]')
    if (themeMeta) {
      themeMeta.setAttribute(
        'content',
        resolvedTheme === 'dark' ? '#08111E' : '#F4F7FB',
      )
    }
  }, [resolvedTheme, reducedEffects])

  useEffect(() => {
    const handleVisibilityChange = () => {
      setBackgroundShieldActive(document.visibilityState === 'hidden')
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () =>
      document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [])

  useEffect(() => {
    if (!toastMessage) {
      return
    }
    const timer = window.setTimeout(() => setToastMessage(null), 2800)
    return () => window.clearTimeout(timer)
  }, [toastMessage])

  const openQuickTxWithKind = (kind: TransactionKind) => {
    setQuickTxKind(kind)
    setActiveSheet('quick-transaction')
  }

  return (
    <AppShell
      activeArea={activeArea}
      viewportMode={viewportMode}
      resolvedTheme={resolvedTheme}
      sidebarCollapsed={sidebarCollapsed}
      privacyHidden={privacyHidden}
      backgroundShieldActive={backgroundShieldActive}
      toastMessage={toastMessage}
      onSelectArea={setActiveArea}
      onChangeViewport={setViewportMode}
      onChangeTheme={setThemeMode}
      onToggleSidebar={() => setSidebarCollapsed((prev) => !prev)}
      onTogglePrivacy={() => setPrivacyHidden((prev) => !prev)}
      onOpenQuickTx={() => openQuickTxWithKind('expense')}
      onOpenSheet={setActiveSheet}
      sheets={
        <>
          <FinancialKeypadSheet
            key={`${quickTxKind}-${String(activeSheet === 'quick-transaction')}`}
            open={activeSheet === 'quick-transaction'}
            initialKind={quickTxKind}
            onClose={() => setActiveSheet(null)}
            onVisualSubmitFeedback={(msg) => setToastMessage(msg)}
          />

          <GlobalSheets
            activeSheet={activeSheet}
            themeMode={themeMode}
            resolvedTheme={resolvedTheme}
            viewportMode={viewportMode}
            privacyHidden={privacyHidden}
            reducedEffects={reducedEffects}
            onClose={() => setActiveSheet(null)}
            onChangeThemeMode={setThemeMode}
            onChangeViewportMode={setViewportMode}
            onTogglePrivacy={() => setPrivacyHidden((prev) => !prev)}
            onToggleReducedEffects={() => setReducedEffects((prev) => !prev)}
          />
        </>
      }
    >
      {activeArea === 'overview' ? (
        <HomeScreen
          monthIndex={monthIndex}
          onChangeMonth={setMonthIndex}
          onOpenQuickTx={openQuickTxWithKind}
          onNavigate={setActiveArea}
        />
      ) : null}

      {activeArea === 'transactions' ? (
        <TransactionsScreen onOpenQuickTx={openQuickTxWithKind} />
      ) : null}

      {activeArea === 'accounts' ? <AccountsScreen /> : null}

      {activeArea === 'planning' ? (
        <PlanningScreen onOpenQuickTx={openQuickTxWithKind} />
      ) : null}

      {activeArea === 'analysis' ? (
        <AnalysisScreen
          monthIndex={monthIndex}
          onNotifyPdfPreview={() =>
            setToastMessage(
              'Geração de PDF mensal será habilitada na Etapa 6 com dados reais.',
            )
          }
        />
      ) : null}
    </AppShell>
  )
}

export default App

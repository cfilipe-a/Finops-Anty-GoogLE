import type { DomainError, FinanceLedgerState, LedgerOperationOutcome } from '../../core/finance'
import { createEmptyLedgerState } from '../../core/finance'
import { createDemoFinanceLedger } from '../fixtures/demoFinanceLedger'
import type { WorkspaceMode } from './sessionTypes'

export interface FinanceSessionState {
  readonly mode: WorkspaceMode
  readonly demoLedger: FinanceLedgerState
  readonly userLedger: FinanceLedgerState
}

export type FinanceSessionTransition<TResult = void> =
  | { readonly ok: true; readonly state: FinanceSessionState; readonly result: TResult }
  | { readonly ok: false; readonly state: FinanceSessionState; readonly errors: readonly DomainError[] }

/** Creates isolated native ledgers; both remain exclusively in memory. */
export function createFinanceSessionState(): FinanceSessionState {
  return {
    mode: 'demo',
    demoLedger: createDemoFinanceLedger(),
    userLedger: createEmptyLedgerState(),
  }
}

export function selectFinanceWorkspaceMode(
  state: FinanceSessionState,
  mode: WorkspaceMode,
): FinanceSessionState {
  return state.mode === mode ? state : { ...state, mode }
}

/** Resets only the selected workspace; the other workspace remains untouched. */
export function resetFinanceWorkspace(
  state: FinanceSessionState,
): FinanceSessionState {
  if (state.mode === 'demo') {
    return { ...state, demoLedger: createDemoFinanceLedger() }
  }
  return { ...state, userLedger: createEmptyLedgerState() }
}

/** Applies a Finance Core operation atomically to the active workspace. */
export function applyFinanceOperation<TResult>(
  state: FinanceSessionState,
  operation: LedgerOperationOutcome<TResult>,
): FinanceSessionTransition<TResult> {
  if (!operation.ok) return { ok: false, state, errors: operation.errors }
  return {
    ok: true,
    result: operation.result,
    state: state.mode === 'demo'
      ? { ...state, demoLedger: operation.nextState }
      : { ...state, userLedger: operation.nextState },
  }
}

export function getActiveFinanceLedger(
  state: FinanceSessionState,
): FinanceLedgerState {
  return state.mode === 'demo' ? state.demoLedger : state.userLedger
}

import type { WorkspaceMode, WorkspaceState } from '../../core/v01Types'
import { createDemoWorkspaceState } from '../../core/v01DemoDataset'
import {
  createEmptyLedgerState,
  type FinanceLedgerState,
  type IsoTimestamp,
  type OperationContext,
  type LedgerOperationOutcome,
} from '../../core/finance'
import { convertDemoWorkspaceToLedger } from '../adapters/demoWorkspaceToLedger'

export interface FinanceSessionState {
  readonly mode: WorkspaceMode
  readonly demoLedger: FinanceLedgerState
  readonly userLedger: FinanceLedgerState
}

export interface FinanceSessionInitialization {
  readonly createdAt: IsoTimestamp
  readonly demoWorkspace?: WorkspaceState
}

export type FinanceSessionTransition<TResult = void> =
  | { readonly ok: true; readonly state: FinanceSessionState; readonly result: TResult }
  | { readonly ok: false; readonly state: FinanceSessionState; readonly errors: LedgerOperationOutcome<TResult> extends infer _ ? readonly import('../../core/finance').DomainError[] : never }

/**
 * Creates both isolated in-memory ledgers. Demo data is converted once at session
 * initialization; the user's workspace always starts as a genuinely empty ledger.
 */
export function createFinanceSessionState(
  options: FinanceSessionInitialization,
): FinanceSessionState {
  const conversion = convertDemoWorkspaceToLedger(
    options.demoWorkspace ?? createDemoWorkspaceState(),
    { createdAt: options.createdAt },
  )
  if (!conversion.ok) {
    throw new Error(
      `Demo fixture could not be converted to FinanceLedgerState: ${conversion.errors.map(item => item.message).join('; ')}`,
    )
  }

  return {
    mode: 'demo',
    demoLedger: conversion.value.ledger,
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
  options: FinanceSessionInitialization,
): FinanceSessionState {
  if (state.mode === 'demo') {
    const conversion = convertDemoWorkspaceToLedger(
      options.demoWorkspace ?? createDemoWorkspaceState(),
      { createdAt: options.createdAt },
    )
    if (!conversion.ok) {
      throw new Error(
        `Demo fixture could not be reset: ${conversion.errors.map(item => item.message).join('; ')}`,
      )
    }
    return { ...state, demoLedger: conversion.value.ledger }
  }

  return { ...state, userLedger: createEmptyLedgerState() }
}

/**
 * Applies a Financial Core operation atomically to the active workspace.
 * A failed operation returns the original session state unchanged.
 */
export function applyFinanceOperation<TResult>(
  state: FinanceSessionState,
  operation: LedgerOperationOutcome<TResult>,
): FinanceSessionTransition<TResult> {
  if (!operation.ok) {
    return { ok: false, state, errors: operation.errors }
  }

  return {
    ok: true,
    result: operation.result,
    state:
      state.mode === 'demo'
        ? { ...state, demoLedger: operation.nextState }
        : { ...state, userLedger: operation.nextState },
  }
}

export function getActiveFinanceLedger(
  state: FinanceSessionState,
): FinanceLedgerState {
  return state.mode === 'demo' ? state.demoLedger : state.userLedger
}

/** Creates an explicit context factory for application commands without using storage. */
export function createSessionOperationContext(
  input: Omit<OperationContext, 'generateId'> & {
    readonly generateId: OperationContext['generateId']
  },
): OperationContext {
  return input
}

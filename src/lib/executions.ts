import type { Execution, Side } from './types'

export type ExecutionKind = 'entry' | 'add' | 'partial' | 'exit'

export interface ExecutionRow extends Execution {
  kind: ExecutionKind
  /** Contracts held after this fill */
  position: number
}

export const EXECUTION_LABEL: Record<ExecutionKind, string> = {
  entry: 'Wejście',
  add: 'Dołożenie',
  partial: 'Częściowe wyjście',
  exit: 'Wyjście',
}

/** Labels each fill of a position: first entry, add-ons, partial exits and the final exit. */
export function describeExecutions(side: Side, executions: Execution[]): ExecutionRow[] {
  const open = side === 'long' ? 'buy' : 'sell'
  let pos = 0
  return executions.map((e, i) => {
    const opening = e.side === open
    pos += opening ? e.qty : -e.qty
    const kind: ExecutionKind = opening ? (i === 0 ? 'entry' : 'add') : pos > 1e-9 ? 'partial' : 'exit'
    return { ...e, kind, position: Math.max(0, pos) }
  })
}

/** True when the position was built or closed in more than one fill. */
export const isScaled = (executions?: Execution[]) => (executions?.length ?? 0) > 2

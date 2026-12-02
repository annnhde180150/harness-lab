import { vnDayIndex } from '../wallet/time'
import { type Account, balanceAt, isValidPoints, takePoints } from '../wallet/wallet'

export const DAILY_TRANSFER_LIMIT = 1000

export type TransferErrorCode =
  | 'INVALID_POINTS'
  | 'INVALID_RECIPIENT'
  | 'SAME_CUSTOMER'
  | 'TRANSFER_LIMIT_EXCEEDED'
  | 'INSUFFICIENT_POINTS'

export type TransferResult =
  | { ok: true; body: { transferred: number; fromBalance: number; toBalance: number } }
  | { ok: false; error: TransferErrorCode }

export interface TransferStore {
  getAccount(id: string): Account
}

/**
 * R12–R16: chuyển điểm. Kiểm INVALID_POINTS → INVALID_RECIPIENT → SAME_CUSTOMER →
 * TRANSFER_LIMIT_EXCEEDED → INSUFFICIENT_POINTS (INVALID_AT do route kiểm trước).
 * Người nhận nhận đúng các phần lô bị trừ, giữ nguyên hạn (R13); không đổi chi tiêu (R15).
 */
export function transferPoints(
  store: TransferStore,
  fromId: string,
  to: unknown,
  points: unknown,
  at: number,
): TransferResult {
  if (!isValidPoints(points)) return { ok: false, error: 'INVALID_POINTS' }
  if (typeof to !== 'string' || to.length === 0) return { ok: false, error: 'INVALID_RECIPIENT' }
  if (to === fromId) return { ok: false, error: 'SAME_CUSTOMER' }

  const from = store.getAccount(fromId)
  const day = vnDayIndex(at)
  const sentToday = from.transferredByDay[day] ?? 0
  if (sentToday + points > DAILY_TRANSFER_LIMIT) return { ok: false, error: 'TRANSFER_LIMIT_EXCEEDED' }

  const taken = takePoints(from, points, at)
  if (!taken) return { ok: false, error: 'INSUFFICIENT_POINTS' }

  const recipient = store.getAccount(to)
  recipient.lots.push(...taken)
  from.transferredByDay[day] = sentToday + points
  return {
    ok: true,
    body: { transferred: points, fromBalance: balanceAt(from, at), toBalance: balanceAt(recipient, at) },
  }
}

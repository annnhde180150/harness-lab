import type { ErrorCode, PartnerOrderWebhookRequest, PartnerOrderWebhookResponse } from '../../contracts/api'
import { parseAt } from '../wallet/time'
import { type Account, earn } from '../wallet/wallet'

export interface OrderStore {
  getAccount(id: string): Account
  processed: Map<string, PartnerOrderWebhookResponse>
}

export type OrderResult =
  | { ok: true; body: PartnerOrderWebhookResponse }
  | { ok: false; error: ErrorCode }

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.length > 0

/** R10–R11: kiểm tra theo thứ tự INVALID_ORDER → trùng order_id → INVALID_AT → INVALID_AMOUNT, rồi cộng điểm. */
export function processPartnerOrder(store: OrderStore, payload: unknown): OrderResult {
  const p = (typeof payload === 'object' && payload !== null ? payload : {}) as Partial<
    Record<keyof PartnerOrderWebhookRequest, unknown>
  >
  const { order_id, customer_id, total_vnd, paid_at } = p
  if (!isNonEmptyString(order_id) || !isNonEmptyString(customer_id)) {
    return { ok: false, error: 'INVALID_ORDER' }
  }
  const previous = store.processed.get(order_id)
  if (previous) return { ok: true, body: { ...previous, duplicate: true } }

  const atMs = parseAt(paid_at)
  if (atMs === null) return { ok: false, error: 'INVALID_AT' }
  if (typeof total_vnd !== 'number' || !Number.isInteger(total_vnd) || total_vnd <= 0) {
    return { ok: false, error: 'INVALID_AMOUNT' }
  }

  const { earned, balance, tier } = earn(store.getAccount(customer_id), total_vnd, atMs)
  const body: PartnerOrderWebhookResponse = {
    orderId: order_id,
    customerId: customer_id,
    earned,
    balance,
    tier,
    duplicate: false,
  }
  store.processed.set(order_id, body)
  return { ok: true, body }
}

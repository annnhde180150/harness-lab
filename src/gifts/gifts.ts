import { type Account, balanceAt, spendPoints } from '../wallet/wallet'

export interface Gift {
  id: string
  points: number
  stock: number
}

export type GiftErrorCode = 'INVALID_GIFT' | 'OUT_OF_STOCK' | 'INSUFFICIENT_POINTS'

export type GiftResult =
  | { ok: true; body: { giftId: string; pointsSpent: number; balance: number; stock: number } }
  | { ok: false; error: GiftErrorCode }

/** R19: danh mục seed, mỗi kho dữ liệu có tồn kho riêng. */
export function seedGifts(): Map<string, Gift> {
  const gifts: Gift[] = [
    { id: 'STICKER', points: 100, stock: 50 },
    { id: 'MUG', points: 300, stock: 10 },
    { id: 'TUMBLER', points: 600, stock: 5 },
  ]
  return new Map(gifts.map((g) => [g.id, g]))
}

/** R19: kiểm INVALID_GIFT → OUT_OF_STOCK → INSUFFICIENT_POINTS, rồi trừ điểm FIFO (R5) và giảm tồn kho. */
export function redeemGift(catalog: Map<string, Gift>, account: Account, giftId: unknown, at: number): GiftResult {
  const gift = typeof giftId === 'string' ? catalog.get(giftId) : undefined
  if (!gift) return { ok: false, error: 'INVALID_GIFT' }
  if (gift.stock <= 0) return { ok: false, error: 'OUT_OF_STOCK' }
  if (!spendPoints(account, gift.points, at)) return { ok: false, error: 'INSUFFICIENT_POINTS' }
  gift.stock -= 1
  return {
    ok: true,
    body: { giftId: gift.id, pointsSpent: gift.points, balance: balanceAt(account, at), stock: gift.stock },
  }
}

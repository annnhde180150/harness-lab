import { DAY_MS, expiryOf, formatVn, vnYearMonth } from './time'

export type Tier = 'SILVER' | 'GOLD' | 'DIAMOND'

export interface Lot {
  remaining: number
  expiresAt: number
}

export interface Spend {
  amount: number
  expiresAt: number
}

export interface Account {
  lots: Lot[]
  spends: Spend[]
  /** R18: tháng sinh (1–12), null nếu chưa khai. */
  birthdayMonth: number | null
  /** R18: tổng điểm thưởng sinh nhật đã nhận theo năm dương lịch (giờ VN). */
  birthdayBonusByYear: Record<number, number>
  /** R16: tổng điểm đã chuyển đi theo ngày VN (chỉ số ngày kể từ epoch). */
  transferredByDay: Record<number, number>
}

export const POINT_UNIT_VND = 10000
export const MIN_REDEEM = 100
export const REDEEM_STEP = 50
export const BIRTHDAY_BONUS_CAP = 500

export function newAccount(): Account {
  return { lots: [], spends: [], birthdayMonth: null, birthdayBonusByYear: {}, transferredByDay: {} }
}

/** R2: hạng theo tổng chi tiêu còn trong cửa sổ tại thời điểm `at`. */
export function tierAt(account: Account, at: number): Tier {
  const total = account.spends.reduce((sum, s) => (at < s.expiresAt ? sum + s.amount : sum), 0)
  if (total >= 20_000_000) return 'DIAMOND'
  if (total >= 5_000_000) return 'GOLD'
  return 'SILVER'
}

/** R3: điểm cơ bản trước, nhân hệ số sau, làm tròn xuống từng bước. */
export function pointsFor(amount: number, tier: Tier): number {
  const base = Math.floor(amount / POINT_UNIT_VND)
  if (tier === 'DIAMOND') return base * 2
  if (tier === 'GOLD') return Math.floor((base * 3) / 2)
  return base
}

/** R4: số dư = tổng điểm còn lại của các lô còn hạn tại `at`. */
export function balanceAt(account: Account, at: number): number {
  return account.lots.reduce((sum, l) => (at < l.expiresAt ? sum + l.remaining : sum), 0)
}

/** R18: thưởng thêm bằng điểm đã nhân hạng, trần 500 mỗi năm. Ghi nhận phần đã thưởng vào tài khoản. */
function birthdayBonus(account: Account, tierPoints: number, at: number): number {
  const { year, month } = vnYearMonth(at)
  if (account.birthdayMonth !== month) return 0
  const used = account.birthdayBonusByYear[year] ?? 0
  const bonus = Math.max(0, Math.min(tierPoints, BIRTHDAY_BONUS_CAP - used))
  account.birthdayBonusByYear[year] = used + bonus
  return bonus
}

/** R1–R4, R18: ghi nhận giao dịch tích điểm. */
export function earn(account: Account, amount: number, at: number): { earned: number; balance: number; tier: Tier } {
  const tierPoints = pointsFor(amount, tierAt(account, at))
  const earned = tierPoints + birthdayBonus(account, tierPoints, at)
  const expiresAt = expiryOf(at)
  if (earned > 0) account.lots.push({ remaining: earned, expiresAt })
  account.spends.push({ amount, expiresAt })
  return { earned, balance: balanceAt(account, at), tier: tierAt(account, at) }
}

/** R6: points nguyên, tối thiểu 100, bội số của 50. */
export function isValidPoints(points: unknown): points is number {
  return (
    typeof points === 'number' &&
    Number.isInteger(points) &&
    points >= MIN_REDEEM &&
    points % REDEEM_STEP === 0
  )
}

/** R5: trừ điểm FIFO theo hạn, trả các phần lô đã trừ. Trả null nếu không đủ điểm (không trừ gì). */
export function takePoints(account: Account, points: number, at: number): Lot[] | null {
  if (balanceAt(account, at) < points) return null
  const live = account.lots
    .filter((l) => at < l.expiresAt && l.remaining > 0)
    .sort((a, b) => a.expiresAt - b.expiresAt)
  const taken: Lot[] = []
  let left = points
  for (const lot of live) {
    if (left === 0) break
    const take = Math.min(lot.remaining, left)
    lot.remaining -= take
    left -= take
    taken.push({ remaining: take, expiresAt: lot.expiresAt })
  }
  return taken
}

export function spendPoints(account: Account, points: number, at: number): boolean {
  return takePoints(account, points, at) !== null
}

/** R5–R6: tiêu điểm FIFO theo hạn. Trả null nếu không đủ điểm (không trừ gì). */
export function redeem(account: Account, points: number, at: number): { redeemed: number; balance: number } | null {
  if (!spendPoints(account, points, at)) return null
  return { redeemed: points, balance: balanceAt(account, at) }
}

/** R17: các lô còn điểm, còn hạn tại `at` và hết hạn trong `days` ngày tới, sắp theo hạn. */
export function expiringLots(account: Account, at: number, days: number): { points: number; expiresAt: string }[] {
  const until = at + days * DAY_MS
  return account.lots
    .filter((l) => l.remaining > 0 && at < l.expiresAt && l.expiresAt <= until)
    .sort((a, b) => a.expiresAt - b.expiresAt)
    .map((l) => ({ points: l.remaining, expiresAt: formatVn(l.expiresAt) }))
}

const DAY_MS = 24 * 60 * 60 * 1000
const VN_OFFSET_MS = 7 * 60 * 60 * 1000

const ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

/** Parse ISO 8601 có ngày, giờ và múi giờ. Trả về epoch ms, hoặc null nếu sai (R7). */
export function parseAt(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const m = ISO_RE.exec(value)
  if (!m) return null
  const [, y, mo, d, h, mi, s, tz] = m
  const year = Number(y)
  const month = Number(mo)
  const day = Number(d)
  const hour = Number(h)
  const minute = Number(mi)
  const second = s === undefined ? 0 : Number(s)
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return null
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null
  }
  let offsetMs = 0
  if (tz !== 'Z') {
    const oh = Number(tz.slice(1, 3))
    const om = Number(tz.slice(4, 6))
    if (oh > 23 || om > 59) return null
    offsetMs = (oh * 60 + om) * 60 * 1000 * (tz[0] === '-' ? -1 : 1)
  }
  const frac = /\.(\d+)/.exec(value)
  const ms = frac ? Math.floor(Number(`0.${frac[1]}`) * 1000) : 0
  return Date.UTC(year, month - 1, day, hour, minute, second, ms) - offsetMs
}

export { DAY_MS }

/** Chỉ số ngày (kể từ epoch) theo giờ VN của at. */
export function vnDayIndex(at: number): number {
  return Math.floor((at + VN_OFFSET_MS) / DAY_MS)
}

/** Năm và tháng (1–12) theo giờ VN của thời điểm `at`. */
export function vnYearMonth(at: number): { year: number; month: number } {
  const d = new Date(at + VN_OFFSET_MS)
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 }
}

/** Định dạng epoch ms thành ISO 8601 giờ VN (+07:00). */
export function formatVn(at: number): string {
  return `${new Date(at + VN_OFFSET_MS).toISOString().slice(0, 19)}+07:00`
}

/** Parse `YYYY-MM-DD` hợp lệ, trả về tháng (1–12) hoặc null (R18). */
export function parseBirthdayMonth(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return null
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return null
  }
  return month
}

/** Hạn (epoch ms) của điểm/chi tiêu phát sinh lúc `at`: 00:00:00 giờ VN của ngày D + 365 (R4). */
export function expiryOf(at: number): number {
  const dayIndex = Math.floor((at + VN_OFFSET_MS) / DAY_MS)
  return (dayIndex + 365) * DAY_MS - VN_OFFSET_MS
}

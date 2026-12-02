import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app'

type App = ReturnType<typeof createApp>

const earn = (app: App, id: string, amount: number, at: string) =>
  request(app).post(`/customers/${id}/earn`).send({ amount, at })
const birthday = (app: App, id: string, value: unknown) =>
  request(app).put(`/customers/${id}/birthday`).send({ birthday: value })
const expiring = (app: App, id: string, query: Record<string, string>) =>
  request(app).get(`/customers/${id}/expiring`).query(query)
const giftRedeem = (app: App, id: string, giftId: unknown, at?: string) =>
  request(app).post(`/customers/${id}/redeem-gift`).send({ giftId, at })

describe('R17: điểm sắp hết hạn', () => {
  async function seed() {
    const app = createApp()
    await earn(app, 'a', 100000, '2026-01-10T10:00:00+07:00') // 10 điểm, hạn 2027-01-10 00:00 +07
    await earn(app, 'a', 200000, '2026-03-01T10:00:00+07:00') // 20 điểm, hạn 2027-03-01 00:00 +07
    return app
  }

  it('R17: days=30 chỉ trả lô hết hạn trong 30 ngày tới', async () => {
    const res = await expiring(await seed(), 'a', { at: '2026-12-20T10:00:00+07:00', days: '30' })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ lots: [{ points: 10, expiresAt: '2027-01-10T00:00:00+07:00' }] })
  })

  it('R17: sắp theo hạn tăng dần, mặc định days=30', async () => {
    const app = await seed()
    const wide = await expiring(app, 'a', { at: '2026-12-20T10:00:00+07:00', days: '100' })
    expect(wide.body.lots.map((l: { points: number }) => l.points)).toEqual([10, 20])
    const def = await expiring(app, 'a', { at: '2026-12-20T10:00:00+07:00' })
    expect(def.body.lots).toHaveLength(1)
  })

  it('R17: lô đã hết hạn tại at không được liệt kê', async () => {
    const res = await expiring(await seed(), 'a', { at: '2027-01-10T00:00:00+07:00', days: '60' })
    expect(res.body).toEqual({ lots: [{ points: 20, expiresAt: '2027-03-01T00:00:00+07:00' }] })
  })

  it('R17: days sai → INVALID_DAYS; at sai kiểm trước', async () => {
    const app = await seed()
    for (const days of ['0', '-5', '1.5', 'abc', '366']) {
      const res = await expiring(app, 'a', { at: '2026-12-20T10:00:00+07:00', days })
      expect(res.body).toEqual({ error: 'INVALID_DAYS' })
    }
    const bad = await expiring(app, 'a', { days: 'abc' })
    expect(bad.body).toEqual({ error: 'INVALID_AT' })
  })
})

describe('R18: tháng sinh nhật nhân đôi', () => {
  it('R18: giao dịch trong tháng sinh được ×2 sau hệ số hạng', async () => {
    const app = createApp()
    expect((await birthday(app, 'b', '1990-03-15')).body).toEqual({ birthday: '1990-03-15' })
    const res = await earn(app, 'b', 259000, '2026-03-20T10:00:00+07:00')
    expect(res.body).toEqual({ earned: 50, balance: 50, tier: 'SILVER' })
  })

  it('R18: ngoài tháng sinh hoặc chưa khai thì không thưởng', async () => {
    const app = createApp()
    await birthday(app, 'b', '1990-03-15')
    expect((await earn(app, 'b', 259000, '2026-04-20T10:00:00+07:00')).body.earned).toBe(25)
    expect((await earn(app, 'none', 259000, '2026-03-20T10:00:00+07:00')).body.earned).toBe(25)
  })

  it('R18: tháng tính theo giờ VN', async () => {
    const app = createApp()
    await birthday(app, 'b', '1990-03-15')
    // 18:00Z 31/03 = 01:00 01/04 giờ VN → không thưởng
    expect((await earn(app, 'b', 100000, '2026-03-31T18:00:00Z')).body.earned).toBe(10)
    // 20:00Z 28/02 = 03:00 01/03 giờ VN → thưởng
    expect((await earn(app, 'b', 100000, '2026-02-28T20:00:00Z')).body.earned).toBe(20)
  })

  it('R18: tối đa 500 điểm thưởng mỗi năm, sang năm mới tính lại', async () => {
    const app = createApp()
    await birthday(app, 'b', '1990-03-15')
    expect((await earn(app, 'b', 4000000, '2026-03-02T10:00:00+07:00')).body.earned).toBe(800) // 400 + 400
    expect((await earn(app, 'b', 2000000, '2026-03-03T10:00:00+07:00')).body.earned).toBe(300) // 200 + 100 (chạm trần)
    expect((await earn(app, 'b', 1000000, '2026-03-04T10:00:00+07:00')).body.earned).toBe(150) // GOLD ×1,5, hết thưởng
    // năm sau: hạn mức mới, hạng GOLD → 10 × 1,5 = 15, thưởng 15
    expect((await earn(app, 'b', 100000, '2027-03-01T10:00:00+07:00')).body.earned).toBe(30)
  })

  it('R18: INVALID_BIRTHDAY khi sai định dạng hoặc ngày không tồn tại', async () => {
    const app = createApp()
    for (const v of ['1990-02-30', '15/03/1990', '1990-3-5', 123, undefined]) {
      const res = await birthday(app, 'b', v)
      expect(res.status).toBe(400)
      expect(res.body).toEqual({ error: 'INVALID_BIRTHDAY' })
    }
  })
})

describe('R19: danh mục quà có tồn kho', () => {
  const AT = '2026-03-01T10:00:00+07:00'

  it('R19: đổi quà trừ điểm và giảm tồn kho', async () => {
    const app = createApp()
    await earn(app, 'c', 1000000, AT) // 100 điểm
    await earn(app, 'c', 2000000, AT) // GOLD? 1M < 5M nên SILVER → +200 = 300
    const res = await giftRedeem(app, 'c', 'MUG', AT)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ giftId: 'MUG', pointsSpent: 300, balance: 0, stock: 9 })
  })

  it('R19: hết hàng thì từ chối, không trừ điểm', async () => {
    const app = createApp()
    await earn(app, 'c', 40000000, AT) // 4000 điểm
    for (let i = 0; i < 5; i++) expect((await giftRedeem(app, 'c', 'TUMBLER', AT)).status).toBe(200)
    const res = await giftRedeem(app, 'c', 'TUMBLER', AT)
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: 'OUT_OF_STOCK' })
    const bal = await request(app).get('/customers/c/balance').query({ at: AT })
    expect(bal.body.points).toBe(1000)
  })

  it('R19: thiếu điểm → INSUFFICIENT_POINTS, tồn kho không đổi', async () => {
    const app = createApp()
    await earn(app, 'd', 1000000, AT)
    const res = await giftRedeem(app, 'd', 'MUG', AT)
    expect(res.body).toEqual({ error: 'INSUFFICIENT_POINTS' })
    const list = await request(app).get('/gifts')
    expect(list.body.gifts.find((g: { id: string }) => g.id === 'MUG').stock).toBe(10)
  })

  it('R19: quà không tồn tại → INVALID_GIFT; at sai kiểm trước', async () => {
    const app = createApp()
    expect((await giftRedeem(app, 'd', 'NOPE', AT)).body).toEqual({ error: 'INVALID_GIFT' })
    expect((await giftRedeem(app, 'd', undefined, AT)).body).toEqual({ error: 'INVALID_GIFT' })
    expect((await giftRedeem(app, 'd', 'NOPE')).body).toEqual({ error: 'INVALID_AT' })
  })

  it('R19: mỗi createApp() có tồn kho riêng', async () => {
    const a = createApp()
    await earn(a, 'c', 1000000, AT)
    await giftRedeem(a, 'c', 'STICKER', AT)
    const b = await request(createApp()).get('/gifts')
    expect(b.body.gifts.find((g: { id: string }) => g.id === 'STICKER').stock).toBe(50)
  })
})

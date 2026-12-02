import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../src/app'

type App = ReturnType<typeof createApp>

const AT = '2026-03-01T10:00:00+07:00'
const earn = (app: App, id: string, amount: number, at: string) =>
  request(app).post(`/customers/${id}/earn`).send({ amount, at })
const transfer = (app: App, id: string, body: Record<string, unknown>) =>
  request(app).post(`/customers/${id}/transfer`).send(body)
const redeem = (app: App, id: string, points: number, at: string) =>
  request(app).post(`/customers/${id}/redeem`).send({ points, at })
const balance = (app: App, id: string, at: string) => request(app).get(`/customers/${id}/balance`).query({ at })
const expiring = (app: App, id: string, at: string) =>
  request(app).get(`/customers/${id}/expiring`).query({ at, days: '365' })

describe('M3: chuyển điểm', () => {
  it('R13: lô đi theo, giữ nguyên hạn gốc', async () => {
    const app = createApp()
    await earn(app, 'a', 1000000, '2026-01-10T10:00:00+07:00') // lô A 100, hạn 2027-01-10
    await earn(app, 'a', 1000000, '2026-02-10T10:00:00+07:00') // lô B 100, hạn 2027-02-10
    const res = await transfer(app, 'a', { to: 'b', points: 150, at: AT })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ transferred: 150, fromBalance: 50, toBalance: 150 })
    const lots = await expiring(app, 'b', AT)
    expect(lots.body.lots).toEqual([
      { points: 100, expiresAt: '2027-01-10T00:00:00+07:00' },
      { points: 50, expiresAt: '2027-02-10T00:00:00+07:00' },
    ])
  })

  it('R14: người nhận tiêu theo hạn sớm nhất, dù nhận sau', async () => {
    const app = createApp()
    await earn(app, 'a', 1000000, '2026-01-10T10:00:00+07:00') // 100 điểm, hạn 2027-01-10
    await earn(app, 'b', 1000000, '2026-02-10T10:00:00+07:00') // 100 điểm, hạn 2027-02-10
    await transfer(app, 'a', { to: 'b', points: 100, at: AT })
    expect((await redeem(app, 'b', 100, AT)).body.balance).toBe(100)
    const lots = await expiring(app, 'b', AT)
    expect(lots.body.lots).toEqual([{ points: 100, expiresAt: '2027-02-10T00:00:00+07:00' }])
  })

  it('R15: chuyển điểm không đổi chi tiêu xét hạng, người nhận không được nhân hệ số', async () => {
    const app = createApp()
    await earn(app, 'a', 6000000, '2026-01-10T10:00:00+07:00') // GOLD, 600 điểm
    await transfer(app, 'a', { to: 'b', points: 500, at: AT })
    expect((await balance(app, 'a', AT)).body.tier).toBe('GOLD')
    expect((await balance(app, 'b', AT)).body).toEqual({ points: 500, tier: 'SILVER' })
    expect((await earn(app, 'b', 100000, AT)).body.earned).toBe(10)
  })

  it('R16: tối đa 1.000 điểm mỗi ngày VN, ngày sau tính lại, nhận không giới hạn', async () => {
    const app = createApp()
    await earn(app, 'a', 40000000, '2026-03-01T09:00:00+07:00') // 4000 điểm
    expect((await transfer(app, 'a', { to: 'b', points: 600, at: AT })).status).toBe(200)
    const over = await transfer(app, 'a', { to: 'b', points: 450, at: AT })
    expect(over.status).toBe(400)
    expect(over.body).toEqual({ error: 'TRANSFER_LIMIT_EXCEEDED' })
    expect((await transfer(app, 'a', { to: 'c', points: 400, at: AT })).status).toBe(200) // đủ 1.000
    // 16:30Z 01/03 = 23:30 01/03 giờ VN vẫn cùng ngày; 17:00Z = 00:00 02/03 ngày mới
    const sameDay = await transfer(app, 'a', { to: 'b', points: 100, at: '2026-03-01T16:30:00Z' })
    expect(sameDay.body).toEqual({ error: 'TRANSFER_LIMIT_EXCEEDED' })
    expect((await transfer(app, 'a', { to: 'b', points: 100, at: '2026-03-01T17:00:00Z' })).status).toBe(200)
    // người nhận b có hạn mức gửi riêng của mình
    expect((await transfer(app, 'b', { to: 'c', points: 700, at: '2026-03-01T17:00:00Z' })).status).toBe(200)
  })

  it('R12: INSUFFICIENT_POINTS không thay đổi gì, không tính vào hạn mức', async () => {
    const app = createApp()
    await earn(app, 'a', 1000000, AT) // 100 điểm
    const res = await transfer(app, 'a', { to: 'b', points: 150, at: AT })
    expect(res.body).toEqual({ error: 'INSUFFICIENT_POINTS' })
    expect((await balance(app, 'a', AT)).body.points).toBe(100)
    expect((await balance(app, 'b', AT)).body.points).toBe(0)
    expect((await transfer(app, 'a', { to: 'b', points: 100, at: AT })).status).toBe(200)
  })

  it('R12: lỗi đầu vào và thứ tự kiểm', async () => {
    const app = createApp()
    await earn(app, 'a', 1000000, AT)
    const err = async (body: Record<string, unknown>) => (await transfer(app, 'a', body)).body
    expect(await err({ to: 'b', points: 100 })).toEqual({ error: 'INVALID_AT' })
    expect(await err({ to: 'b', points: 120, at: AT })).toEqual({ error: 'INVALID_POINTS' })
    expect(await err({ points: 100, at: AT })).toEqual({ error: 'INVALID_RECIPIENT' })
    expect(await err({ to: '', points: 100, at: AT })).toEqual({ error: 'INVALID_RECIPIENT' })
    expect(await err({ to: 'a', points: 100, at: AT })).toEqual({ error: 'SAME_CUSTOMER' })
    // INVALID_POINTS trước INVALID_RECIPIENT; SAME_CUSTOMER trước TRANSFER_LIMIT_EXCEEDED
    expect(await err({ points: 50, at: AT })).toEqual({ error: 'INVALID_POINTS' })
    expect(await err({ to: 'a', points: 2000, at: AT })).toEqual({ error: 'SAME_CUSTOMER' })
    // TRANSFER_LIMIT_EXCEEDED trước INSUFFICIENT_POINTS
    expect(await err({ to: 'b', points: 2000, at: AT })).toEqual({ error: 'TRANSFER_LIMIT_EXCEEDED' })
  })
})

import { createHmac } from 'node:crypto'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../src/app'

const SECRET = 'test-secret'
const sign = (body: string, secret = SECRET) => createHmac('sha256', secret).update(body).digest('hex')

const order = (over: Record<string, unknown> = {}) => ({
  order_id: 'o1',
  customer_id: 'c1',
  total_vnd: 259000,
  paid_at: '2026-01-10T10:00:00+07:00',
  ...over,
})

function post(app: ReturnType<typeof createApp>, payload: unknown, sig?: string) {
  const body = typeof payload === 'string' ? payload : JSON.stringify(payload)
  const req = request(app).post('/webhooks/partner-orders').set('Content-Type', 'application/json')
  req.set('X-Signature', sig ?? sign(body))
  return req.send(body)
}

describe('POST /webhooks/partner-orders', () => {
  let saved: string | undefined
  beforeEach(() => {
    saved = process.env.PARTNER_WEBHOOK_SECRET
    process.env.PARTNER_WEBHOOK_SECRET = SECRET
  })
  afterEach(() => {
    if (saved === undefined) Reflect.deleteProperty(process.env, 'PARTNER_WEBHOOK_SECRET')
    else process.env.PARTNER_WEBHOOK_SECRET = saved
  })

  it('R9: cộng điểm khi chữ ký đúng', async () => {
    const res = await post(createApp(), order())
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      orderId: 'o1',
      customerId: 'c1',
      earned: 25,
      balance: 25,
      tier: 'SILVER',
      duplicate: false,
    })
  })

  it('R9: thiếu header → 401', async () => {
    const res = await request(createApp())
      .post('/webhooks/partner-orders')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(order()))
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ error: 'INVALID_SIGNATURE' })
  })

  it('R9: sai chữ ký (kể cả độ dài khác) → 401', async () => {
    const app = createApp()
    expect((await post(app, order(), sign('x', 'other'))).status).toBe(401)
    expect((await post(app, order(), 'abc')).status).toBe(401)
  })

  it('R9: chưa cấu hình secret → 401', async () => {
    const body = JSON.stringify(order())
    const sig = sign(body)
    Reflect.deleteProperty(process.env, 'PARTNER_WEBHOOK_SECRET')
    const res = await post(createApp(), body, sig)
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ error: 'INVALID_SIGNATURE' })
  })

  it('R9: ký trên raw body, không phải JSON đã parse', async () => {
    const raw = '{ "order_id":"o1", "customer_id":"c1", "total_vnd":259000, "paid_at":"2026-01-10T10:00:00+07:00" }'
    expect((await post(createApp(), raw)).status).toBe(200)
  })

  it('R10: INVALID_ORDER khi thiếu order_id hoặc customer_id', async () => {
    const app = createApp()
    for (const p of [order({ order_id: undefined }), order({ customer_id: '' }), '[]', 'not json']) {
      const res = await post(app, p)
      expect(res.status).toBe(400)
      expect(res.body).toEqual({ error: 'INVALID_ORDER' })
    }
  })

  it('R10: INVALID_AT trước INVALID_AMOUNT', async () => {
    const app = createApp()
    const r1 = await post(app, order({ paid_at: '2026-01-10T10:00:00', total_vnd: -1 }))
    expect(r1.body).toEqual({ error: 'INVALID_AT' })
    const r2 = await post(app, order({ total_vnd: 1.5 }))
    expect(r2.status).toBe(400)
    expect(r2.body).toEqual({ error: 'INVALID_AMOUNT' })
    expect((await post(app, order({ total_vnd: '100000' }))).body).toEqual({ error: 'INVALID_AMOUNT' })
  })

  it('R10: đơn lỗi không bị ghi nhận, gửi lại đơn đúng vẫn cộng', async () => {
    const app = createApp()
    await post(app, order({ total_vnd: 0 }))
    const res = await post(app, order())
    expect(res.body.duplicate).toBe(false)
    expect(res.body.earned).toBe(25)
  })

  it('R11: trùng order_id trả response lần đầu, duplicate true, không cộng thêm', async () => {
    const app = createApp()
    await post(app, order())
    const res = await post(app, order({ total_vnd: 9_000_000 }))
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      orderId: 'o1',
      customerId: 'c1',
      earned: 25,
      balance: 25,
      tier: 'SILVER',
      duplicate: true,
    })
    const bal = await request(app).get('/customers/c1/balance').query({ at: '2026-01-11T00:00:00+07:00' })
    expect(bal.body).toEqual({ points: 25, tier: 'SILVER' })
  })

  it('R11: trùng order_id vẫn được trả dù body lần sau sai dữ liệu (INVALID_ORDER → trùng → INVALID_AT)', async () => {
    const app = createApp()
    await post(app, order())
    const res = await post(app, order({ paid_at: 'bad' }))
    expect(res.status).toBe(200)
    expect(res.body.duplicate).toBe(true)
  })

  it('R3: dùng chung ví với M1 (hạng ảnh hưởng hệ số)', async () => {
    const app = createApp()
    await request(app).post('/customers/c1/earn').send({ amount: 5_000_000, at: '2026-01-01T10:00:00+07:00' })
    const res = await post(app, order({ total_vnd: 195000, paid_at: '2026-01-02T10:00:00+07:00' }))
    expect(res.body.earned).toBe(28)
    expect(res.body.tier).toBe('GOLD')
  })
})

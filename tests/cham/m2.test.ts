// Bộ test nghiệm thu M2 – Webhook KDN Order cộng điểm. Mỗi dòng bảng nghiệm thu là 1 test.
import { createHmac } from 'node:crypto'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PARTNER_SIGNATURE_HEADER } from '../../contracts/api'
import { createApp } from '../../src/app'

type App = ReturnType<typeof createApp>

const SECRET = 'test-secret-m2'

function sign(raw: string, secret = SECRET) {
  return createHmac('sha256', secret).update(raw).digest('hex')
}

function order(over: Record<string, unknown> = {}) {
  return {
    order_id: 'DH001',
    customer_id: 'kh1',
    total_vnd: 259000,
    paid_at: '2026-03-01T10:00:00+07:00',
    ...over,
  }
}

/** Gửi webhook. `signature` mặc định là chữ ký đúng trên raw body; null = không gửi header. */
function webhook(app: App, payload: unknown, signature?: string | null) {
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload)
  const req = request(app).post('/webhooks/partner-orders').set('Content-Type', 'application/json')
  if (signature !== null) req.set(PARTNER_SIGNATURE_HEADER, signature ?? sign(raw))
  return req.send(raw)
}

function earn(app: App, id: string, amount: unknown, at?: string) {
  return request(app).post(`/customers/${id}/earn`).send({ amount, at })
}

function balance(app: App, id: string, at?: string) {
  const req = request(app).get(`/customers/${id}/balance`)
  return at === undefined ? req : req.query({ at })
}

describe('Nghiệm thu M2 – Webhook KDN Order cộng điểm', () => {
  let savedSecret: string | undefined
  beforeEach(() => {
    savedSecret = process.env.PARTNER_WEBHOOK_SECRET
    process.env.PARTNER_WEBHOOK_SECRET = SECRET
  })
  afterEach(() => {
    if (savedSecret === undefined) Reflect.deleteProperty(process.env, 'PARTNER_WEBHOOK_SECRET')
    else process.env.PARTNER_WEBHOOK_SECRET = savedSecret
  })

  it('R9+R10: ký đúng thì cộng điểm, trả PartnerOrderWebhookResponse', async () => {
    const res = await webhook(createApp(), order())
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      orderId: 'DH001',
      customerId: 'kh1',
      earned: 25,
      balance: 25,
      tier: 'SILVER',
      duplicate: false,
    })
  })

  it('R11: gửi lại cùng order_id trả response lần đầu với duplicate true, không cộng thêm', async () => {
    const app = createApp()
    await webhook(app, order())
    const res = await webhook(app, order())
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      orderId: 'DH001',
      customerId: 'kh1',
      earned: 25,
      balance: 25,
      tier: 'SILVER',
      duplicate: true,
    })
    expect((await balance(app, 'kh1', '2026-03-01T11:00:00+07:00')).body).toEqual({ points: 25, tier: 'SILVER' })
  })

  it('R9: ký bằng secret khác thì 401 INVALID_SIGNATURE, không cộng điểm', async () => {
    const app = createApp()
    const raw = JSON.stringify(order())
    const res = await webhook(app, raw, sign(raw, 'secret-khac'))
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ error: 'INVALID_SIGNATURE' })
    expect((await balance(app, 'kh1', '2026-03-01T11:00:00+07:00')).body).toEqual({ points: 0, tier: 'SILVER' })
  })

  it('R9: thiếu header X-Signature thì 401 INVALID_SIGNATURE', async () => {
    const res = await webhook(createApp(), order(), null)
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ error: 'INVALID_SIGNATURE' })
  })

  it('R9: chữ ký tính trên raw body (có dấu cách lạ), không phải JSON.stringify(req.body)', async () => {
    const raw =
      '{"order_id": "DH002", "customer_id": "kh1",  "total_vnd": 259000, "paid_at": "2026-03-01T10:00:00+07:00" }'
    const res = await webhook(createApp(), raw)
    expect(res.status).toBe(200)
    expect(res.body.orderId).toBe('DH002')
  })

  it('R9: chưa cấu hình PARTNER_WEBHOOK_SECRET thì 401 INVALID_SIGNATURE', async () => {
    const raw = JSON.stringify(order())
    Reflect.deleteProperty(process.env, 'PARTNER_WEBHOOK_SECRET')
    const res = await webhook(createApp(), raw, sign(raw))
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ error: 'INVALID_SIGNATURE' })
  })

  it('R10: ký đúng nhưng total_vnd âm thì 400 INVALID_AMOUNT', async () => {
    const res = await webhook(createApp(), order({ total_vnd: -5 }))
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: 'INVALID_AMOUNT' })
  })

  it('R10: ký đúng nhưng thiếu order_id thì 400 INVALID_ORDER', async () => {
    const res = await webhook(createApp(), order({ order_id: undefined }))
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ error: 'INVALID_ORDER' })
  })

  it('R10+R3: webhook dùng chung ví với /earn; hệ số theo hạng ngay trước giao dịch', async () => {
    const app = createApp()
    expect((await earn(app, 'kh2', 4000000, '2026-03-01T10:00:00+07:00')).body).toEqual({
      earned: 400,
      balance: 400,
      tier: 'SILVER',
    })
    const dh3 = await webhook(
      app,
      order({ order_id: 'DH003', customer_id: 'kh2', total_vnd: 1000000, paid_at: '2026-03-02T10:00:00+07:00' }),
    )
    expect(dh3.status).toBe(200)
    expect(dh3.body.earned).toBe(100)
    expect(dh3.body.tier).toBe('GOLD')
    const dh4 = await webhook(
      app,
      order({ order_id: 'DH004', customer_id: 'kh2', total_vnd: 195000, paid_at: '2026-03-03T10:00:00+07:00' }),
    )
    expect(dh4.status).toBe(200)
    expect(dh4.body.earned).toBe(28)
    expect(dh4.body.balance).toBe(528)
  })
})

import express from 'express'
import { type ErrorResponse, PARTNER_SIGNATURE_HEADER } from '../contracts/api'
import { type OrderStore, processPartnerOrder } from './partner/order'
import { verifySignature } from './partner/signature'
import { transferPoints } from './transfer/transfer'
import { redeemGift, seedGifts } from './gifts/gifts'
import { parseAt, parseBirthdayMonth } from './wallet/time'
import { balanceAt, earn, expiringLots, isValidPoints, newAccount, redeem, tierAt, type Account } from './wallet/wallet'
import { statsRouter } from './stats/happy-hour'

export function createApp(): express.Express {
  const app = express()

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' })
  })

  const accounts = new Map<string, Account>()
  const getAccount = (id: string): Account => {
    let acc = accounts.get(id)
    if (!acc) {
      acc = newAccount()
      accounts.set(id, acc)
    }
    return acc
  }
  const orders: OrderStore = { getAccount, processed: new Map() }

  // R9: webhook cần raw body để kiểm chữ ký, nên đăng ký trước express.json().
  app.post('/webhooks/partner-orders', express.raw({ type: () => true, limit: '1mb' }), (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
    const signature = req.header(PARTNER_SIGNATURE_HEADER)
    if (!verifySignature(raw, signature, process.env.PARTNER_WEBHOOK_SECRET)) {
      return res.status(401).json({ error: 'INVALID_SIGNATURE' } satisfies ErrorResponse)
    }
    let payload: unknown
    try {
      payload = JSON.parse(raw.toString('utf8'))
    } catch {
      payload = undefined
    }
    const result = processPartnerOrder(orders, payload)
    if (!result.ok) return res.status(400).json({ error: result.error } satisfies ErrorResponse)
    res.json(result.body)
  })

  app.use(express.json())

  app.post('/customers/:id/earn', (req, res) => {
    const { amount, at } = req.body ?? {}
    const atMs = parseAt(at)
    if (atMs === null) return res.status(400).json({ error: 'INVALID_AT' })
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0) {
      return res.status(400).json({ error: 'INVALID_AMOUNT' })
    }
    res.json(earn(getAccount(req.params.id), amount, atMs))
  })

  app.post('/customers/:id/redeem', (req, res) => {
    const { points, at } = req.body ?? {}
    const atMs = parseAt(at)
    if (atMs === null) return res.status(400).json({ error: 'INVALID_AT' })
    if (!isValidPoints(points)) return res.status(400).json({ error: 'INVALID_POINTS' })
    const result = redeem(getAccount(req.params.id), points, atMs)
    if (!result) return res.status(400).json({ error: 'INSUFFICIENT_POINTS' })
    res.json(result)
  })

  app.get('/customers/:id/balance', (req, res) => {
    const atMs = parseAt(req.query.at)
    if (atMs === null) return res.status(400).json({ error: 'INVALID_AT' })
    const acc = getAccount(req.params.id)
    res.json({ points: balanceAt(acc, atMs), tier: tierAt(acc, atMs) })
  })

  // R12–R16
  app.post('/customers/:id/transfer', (req, res) => {
    const { to, points, at } = req.body ?? {}
    const atMs = parseAt(at)
    if (atMs === null) return res.status(400).json({ error: 'INVALID_AT' })
    const result = transferPoints({ getAccount }, req.params.id, to, points, atMs)
    if (!result.ok) return res.status(400).json({ error: result.error })
    res.json(result.body)
  })

  // R17
  app.get('/customers/:id/expiring', (req, res) => {
    const atMs = parseAt(req.query.at)
    if (atMs === null) return res.status(400).json({ error: 'INVALID_AT' })
    const raw = req.query.days
    const days = raw === undefined ? 30 : typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : Number.NaN
    if (!Number.isInteger(days) || days < 1 || days > 365) return res.status(400).json({ error: 'INVALID_DAYS' })
    res.json({ lots: expiringLots(getAccount(req.params.id), atMs, days) })
  })

  // R18
  app.put('/customers/:id/birthday', (req, res) => {
    const birthday = req.body?.birthday
    const month = parseBirthdayMonth(birthday)
    if (month === null) return res.status(400).json({ error: 'INVALID_BIRTHDAY' })
    getAccount(req.params.id).birthdayMonth = month
    res.json({ birthday })
  })

  // R19
  const gifts = seedGifts()
  app.get('/gifts', (_req, res) => {
    res.json({ gifts: [...gifts.values()].map((g) => ({ id: g.id, points: g.points, stock: g.stock })) })
  })
  app.post('/customers/:id/redeem-gift', (req, res) => {
    const { giftId, at } = req.body ?? {}
    const atMs = parseAt(at)
    if (atMs === null) return res.status(400).json({ error: 'INVALID_AT' })
    const result = redeemGift(gifts, getAccount(req.params.id), giftId, atMs)
    if (!result.ok) return res.status(400).json({ error: result.error })
    res.json(result.body)
  })

  app.use(statsRouter)
  return app
}

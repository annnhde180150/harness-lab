import express from 'express'
import { parseAt } from './wallet/time'
import { balanceAt, earn, isValidPoints, newAccount, redeem, tierAt, type Account } from './wallet/wallet'

export function createApp(): express.Express {
  const app = express()
  app.use(express.json())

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

  return app
}

import { createHmac, timingSafeEqual } from 'node:crypto'

/** R9: HMAC-SHA256 hex của raw body. Secret chưa cấu hình hoặc chữ ký sai → false. */
export function verifySignature(rawBody: Buffer, header: unknown, secret: string | undefined): boolean {
  if (!secret || typeof header !== 'string') return false
  const expected = Buffer.from(createHmac('sha256', secret).update(rawBody).digest('hex'), 'utf8')
  const actual = Buffer.from(header, 'utf8')
  if (actual.length !== expected.length) return false
  return timingSafeEqual(actual, expected)
}

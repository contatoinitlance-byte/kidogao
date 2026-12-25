import {
  createHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCallback)
const KEY_LENGTH = 64
const SCRYPT_OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

export function hashToken(value) {
  return createHash('sha256').update(value).digest('hex')
}

export async function hashPassword(password) {
  const salt = randomBytes(16)
  const key = await scrypt(password, salt, KEY_LENGTH, SCRYPT_OPTIONS)
  return `scrypt$32768$8$1$${salt.toString('hex')}$${key.toString('hex')}`
}

export async function verifyPassword(password, encoded) {
  const [algorithm, n, r, p, saltHex, keyHex] = encoded.split('$')
  if (algorithm !== 'scrypt' || n !== '32768' || r !== '8' || p !== '1' || !saltHex || !keyHex) return false
  const salt = Buffer.from(saltHex, 'hex')
  const expected = Buffer.from(keyHex, 'hex')
  if (expected.length !== KEY_LENGTH) return false
  const actual = await scrypt(password, salt, KEY_LENGTH, SCRYPT_OPTIONS)
  return timingSafeEqual(actual, expected)
}

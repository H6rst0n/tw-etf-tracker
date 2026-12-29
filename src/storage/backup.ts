import type { Book } from '../domain/model'

const format = 'tw-etf-tracker/locked-v1'
const encode = new TextEncoder()
const rawLimit = 20 * 1024 * 1024
export const fileLimit = 28 * 1024 * 1024
// Locked v1 fixes all work factors and lengths. Never take a KDF setting from an uploaded file.
export type LockedFile = { protected: typeof format; salt: string; iv: string; ciphertext: string }
export function isLocked(raw: unknown): raw is LockedFile {
  const f = raw as Partial<LockedFile> | null
  return (
    f?.protected === format &&
    typeof f.iv === 'string' &&
    typeof f.salt === 'string' &&
    typeof f.ciphertext === 'string' &&
    f.ciphertext.length <= fileLimit
  )
}
function base64(bytes: Uint8Array) {
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 16384)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 16384)))
  return btoa(parts.join(''))
}
function decode(value: string) {
  const s = atob(value)
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i)
  return bytes
}
function available() {
  if (!globalThis.crypto?.subtle) throw Error('請使用支援加密的瀏覽器，並透過 HTTPS 開啟網站。')
}
async function key(password: string, salt: Uint8Array<ArrayBuffer>) {
  const source = await crypto.subtle.importKey('raw', encode.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
    source,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
export function plainBackup(book: Book) {
  const text = JSON.stringify(book)
  if (encode.encode(text).length > rawLimit)
    throw Error('帳本已超過 20 MB 備份上限，請先保留這個瀏覽器的資料。')
  return text
}
export async function lockBackup(book: Book, password: string): Promise<LockedFile> {
  available()
  if (password.trim().length < 12) throw Error('備份密碼請至少使用 12 個字元。')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const raw = encode.encode(plainBackup(book))
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encode.encode(format) },
    await key(password, salt),
    raw,
  )
  return {
    protected: format,
    salt: base64(salt),
    iv: base64(iv),
    ciphertext: base64(new Uint8Array(sealed)),
  }
}
export async function openBackup(file: LockedFile, password: string): Promise<unknown> {
  available()
  try {
    if (!isLocked(file) || file.salt.length !== 24 || file.iv.length !== 16) throw Error()
    const salt = decode(file.salt),
      iv = decode(file.iv),
      ciphertext = decode(file.ciphertext)
    if (
      salt.length !== 16 ||
      iv.length !== 12 ||
      ciphertext.length > rawLimit + 16 ||
      ciphertext.length <= 16
    )
      throw Error()
    const raw = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: encode.encode(format) },
      await key(password, salt),
      ciphertext,
    )
    // The caller runs standard book validation and a merge preview for all file types.
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw))
  } catch {
    throw Error('密碼不正確或備份檔已損壞，未變更目前帳本。')
  }
}

export interface ApiAuth {
  /** Plain bearer token. */
  token: string
  /** AES-256 key: 32 bytes encoded as 64 hex characters or Base64. */
  key: string
}

const IV_BYTES = 12
const KEY_BYTES = 32

function decodeKey(value: string): Uint8Array<ArrayBuffer> {
  const text = value.trim()
  let bytes: Uint8Array<ArrayBuffer> | null = null

  if (/^[0-9a-f]{64}$/i.test(text)) {
    bytes = Uint8Array.from(text.match(/../g)!, (pair) => Number.parseInt(pair, 16))
  } else {
    try {
      const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
      bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
    } catch {
      bytes = null
    }
  }

  if (bytes?.length !== KEY_BYTES) {
    throw new Error('AES-256の鍵は32バイト（16進数64文字またはBase64）で指定してください')
  }
  return bytes
}

const importedKeys = new Map<string, Promise<CryptoKey>>()

function importKey(value: string): Promise<CryptoKey> {
  let imported = importedKeys.get(value)
  if (!imported) {
    imported = (async () =>
      crypto.subtle.importKey('raw', decodeKey(value), 'AES-GCM', false, ['encrypt']))()
    importedKeys.set(value, imported)
  }
  return imported
}

// Output: Base64( IV (12 bytes) || ciphertext || GCM tag (16 bytes) ).
// A fresh random IV is used for every call, so each request carries a different value.
export async function encryptBearerToken({ token, key }: ApiAuth): Promise<string> {
  const cryptoKey = await importKey(key)
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cryptoKey, new TextEncoder().encode(token)),
  )

  const combined = new Uint8Array(iv.length + encrypted.length)
  combined.set(iv)
  combined.set(encrypted, iv.length)
  return btoa(String.fromCharCode(...combined))
}

import type { ApiAuth } from '../lib/bearerToken'

// Number of records requested per page (1–100). All lottery types are included.
export const PREDICTIONS_LIMIT = 100
export const PREDICTIONS_OFFSET = 0

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.trim() || 'https://nasuton.com/lottery'

const bearerToken = import.meta.env.VITE_API_BEARER_TOKEN?.trim()

// Sent AES-256-GCM encrypted in the Authorization header. Unset: no header is sent.
export const API_AUTH: ApiAuth | undefined = bearerToken
  ? { token: bearerToken, key: import.meta.env.VITE_API_TOKEN_KEY?.trim() ?? '' }
  : undefined

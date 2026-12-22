/**
 * Autenticación propia de Guía Local (sin proveedores de identidad).
 *
 * El token JWT que emite el backend (`/api/auth/login` o `/api/auth/register`)
 * se guarda en localStorage y se envía como `Authorization: Bearer <token>`.
 */

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')
const TOKEN_KEY = 'guia_local_token'

export const authEnabled = true

export interface AuthAccount {
  email: string
}

export interface AuthResponse {
  token: string
  user: { id: string; email: string; displayName: string }
}

/** No hay redirects OIDC que procesar; se mantiene por compatibilidad con el arranque del chat. */
export async function initAuth(): Promise<null> {
  return null
}

export function getAccessToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function getAccount(): AuthAccount | null {
  return getAccessToken() ? { email: '' } : null
}

async function authRequest(path: string, body: Record<string, unknown>): Promise<AuthResponse> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  let payload: unknown = null
  try {
    payload = await res.json()
  } catch {
    payload = null
  }
  if (!res.ok) {
    const detail =
      payload && typeof payload === 'object' && 'detail' in payload
        ? String((payload as { detail?: unknown }).detail)
        : ''
    throw new Error(detail || `No se pudo completar la operación (${res.status}).`)
  }
  const data = payload as AuthResponse
  if (!data?.token) throw new Error('El backend no devolvió un token de sesión.')
  window.localStorage.setItem(TOKEN_KEY, data.token)
  return data
}

/** Inicia sesión con email + contraseña. */
export async function login(email: string, password: string): Promise<AuthResponse> {
  return authRequest('/api/auth/login', { email, password })
}

/** Crea una cuenta nueva y deja la sesión iniciada. */
export async function register(
  email: string,
  password: string,
  displayName?: string,
): Promise<AuthResponse> {
  return authRequest('/api/auth/register', { email, password, displayName })
}

/** Cierra la sesión local (borra el token). */
export function logout(): void {
  try {
    window.localStorage.removeItem(TOKEN_KEY)
  } catch {
    // sin localStorage: nada que borrar
  }
}

/** Cabecera Authorization lista para fetch (vacía si no hay sesión). */
export async function getAuthHeaders(): Promise<Record<string, string>> {
  const token = getAccessToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

import { getAuthHeaders } from '../auth/auth'
import { ITINERARIES, TOOL_LABELS, planReply } from '../data/mock'
import type {
  AgentInfo,
  ChatEvent,
  Citation,
  ConversationSummary,
  Itinerary,
  Me,
  Message,
} from '../types'

/**
 * Capa de acceso a datos del frontend.
 *
 * Tiene DOS modos:
 *  1. Backend real: FastAPI en /api -> agente `guia-local` agnóstico de proveedor.
 *     El backend emite los mismos ChatEvent que antes simulábamos.
 *  2. Mock (Fase 0): si el backend no está disponible, se usa el generador
 *     simulado para que la web siga siendo navegable.
 *
 * Los componentes de UI no saben en cuál de los dos modos está funcionando.
 */

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

/**
 * Modo demo (respuestas simuladas sin backend) SOLO si se activa explícitamente:
 *   VITE_DEMO_FALLBACK=true
 * Por defecto, si el backend no responde el chat muestra un aviso de "sin conexión".
 */
export const demoFallbackEnabled =
  String(import.meta.env.VITE_DEMO_FALLBACK ?? '').toLowerCase() === 'true'

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function randomBetween(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

// --------------------------------------------------------------------------- salud / modo

let healthCache: { at: number; ok: boolean } | null = null

/** ¿Está disponible el backend real? Se cachea 10 s para no preguntar en cada mensaje. */
export async function isBackendOnline(force = false): Promise<boolean> {
  if (!force && healthCache && Date.now() - healthCache.at < 10_000) return healthCache.ok
  let ok = false
  try {
    const controller = new AbortController()
    // El health del backend comprueba BD y configuración del modelo
    const timer = window.setTimeout(() => controller.abort(), 8000)
    const res = await fetch(`${API_BASE}/api/health`, { signal: controller.signal })
    window.clearTimeout(timer)
    if (res.ok) {
      const data: unknown = await res.json()
      ok = Boolean(data && typeof data === 'object' && (data as { status?: string }).status === 'ok')
    }
  } catch {
    ok = false
  }
  healthCache = { at: Date.now(), ok }
  return ok
}

// --------------------------------------------------------------------------- itinerarios

const itineraryCache = new Map<string, Itinerary>()

function remember(itinerary: Itinerary) {
  itineraryCache.set(itinerary.id, itinerary)
}

/** Lookup síncrono: caché de rutas reales + rutas de ejemplo del mock. */
export function getItinerary(id: string | undefined): Itinerary | undefined {
  if (!id) return undefined
  return itineraryCache.get(id) ?? ITINERARIES[id]
}

/** Busca una ruta: primero en caché/mock y, si no, directamente en el backend. */
export async function fetchItinerary(id: string): Promise<Itinerary | undefined> {
  const local = getItinerary(id)
  if (local) return local
  try {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 8000)
    const res = await fetch(`${API_BASE}/api/itineraries/${encodeURIComponent(id)}`, {
      headers: await getAuthHeaders(),
      signal: controller.signal,
    })
    window.clearTimeout(timer)
    if (!res.ok) return undefined
    const data = (await res.json()) as Itinerary
    remember(data)
    return data
  } catch {
    return undefined
  }
}

// --------------------------------------------------------------------------- usuario e historial

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 8000)
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(await getAuthHeaders()),
        ...(init?.headers ?? {}),
      },
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`API ${res.status}`)
    return (await res.json()) as T
  } finally {
    window.clearTimeout(timer)
  }
}

/** Usuario autenticado (en Fase 3A es el usuario dev del backend). */
export async function fetchMe(): Promise<Me | null> {
  try {
    return await apiJson<Me>("/api/me")
  } catch {
    return null
  }
}

export async function listConversations(): Promise<ConversationSummary[] | null> {
  try {
    return await apiJson<ConversationSummary[]>("/api/conversations")
  } catch {
    return null
  }
}

export async function createConversation(
  title?: string,
): Promise<ConversationSummary | null> {
  try {
    return await apiJson<ConversationSummary>("/api/conversations", {
      method: "POST",
      body: JSON.stringify({ title }),
    })
  } catch {
    return null
  }
}

interface StoredTool {
  id: string
  type?: string
  tool?: string
  label: string
  status: "running" | "done"
}

interface StoredMessage {
  id: string
  role: "user" | "assistant"
  content: string
  status: string
  tools?: StoredTool[]
  citations?: Citation[]
  itineraryId?: string | null
  itinerary?: Itinerary
  agent?: string | null
}

/** Carga una conversación con su historial de mensajes (y cachea sus rutas). */
export async function fetchConversation(
  id: string,
): Promise<{ conversation: ConversationSummary; messages: Message[] } | null> {
  try {
    const data = await apiJson<{
      conversation: ConversationSummary
      messages: StoredMessage[]
    }>(`/api/conversations/${encodeURIComponent(id)}`)
    const messages: Message[] = data.messages.map((m) => {
      if (m.itinerary) remember(m.itinerary)
      return {
        id: m.id,
        role: m.role,
        content: m.content,
        tools: (m.tools ?? []).map((t) => ({
          id: t.id,
          label: t.label,
          status: t.status,
          tool: t.tool ?? t.type,
        })),
        citations: m.citations ?? [],
        itineraryId: m.itineraryId ?? undefined,
        pending: false,
        agent: m.agent ?? undefined,
      }
    })
    return { conversation: data.conversation, messages }
  } catch {
    return null
  }
}

export async function renameConversation(
  id: string,
  title: string,
): Promise<ConversationSummary | null> {
  try {
    return await apiJson<ConversationSummary>(
      `/api/conversations/${encodeURIComponent(id)}`,
      { method: "PATCH", body: JSON.stringify({ title }) },
    )
  } catch {
    return null
  }
}

export async function deleteConversation(id: string): Promise<boolean> {
  try {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 8000)
    const res = await fetch(
      `${API_BASE}/api/conversations/${encodeURIComponent(id)}`,
      { method: "DELETE", headers: await getAuthHeaders(), signal: controller.signal },
    )
    window.clearTimeout(timer)
    return res.ok
  } catch {
    return false
  }
}

// --------------------------------------------------------------------------- ficha del agente

/** Lee del backend la definición real del agente (modelo, tools, instructions). */
export async function fetchAgentInfo(): Promise<AgentInfo | null> {
  try {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 8000)
    const res = await fetch(`${API_BASE}/api/agent`, { signal: controller.signal, cache: 'no-store' })
    window.clearTimeout(timer)
    if (!res.ok) return null
    return (await res.json()) as AgentInfo
  } catch {
    return null
  }
}

// --------------------------------------------------------------------------- chat (mock)

function toolNameForLabel(label: string): string {
  return label === TOOL_LABELS.guide ? 'file_search' : 'web_search'
}


/** Generador simulado de la Fase 0 (fallback si no hay backend). */
async function* streamFromMock(
  input: string,
  signal?: AbortSignal,
): AsyncGenerator<ChatEvent> {
  const plan = planReply(input)

  await sleep(randomBetween(280, 520))
  if (signal?.aborted) return

  for (const label of plan.tools) {
    const id = crypto.randomUUID()
    yield { type: 'tool_start', id, tool: toolNameForLabel(label), label }
    await sleep(randomBetween(550, 950))
    if (signal?.aborted) return
    yield { type: 'tool_done', id }
    await sleep(randomBetween(120, 240))
    if (signal?.aborted) return
  }

  const chunks = plan.reply.match(/\S+\s*/g) ?? [plan.reply]
  for (const chunk of chunks) {
    if (signal?.aborted) return
    yield { type: 'token', value: chunk }
    await sleep(randomBetween(12, 34))
  }

  if (plan.itineraryId) {
    yield { type: 'itinerary_start' }
    await sleep(900)
    if (signal?.aborted) return
    const itinerary = ITINERARIES[plan.itineraryId]
    if (itinerary) remember(itinerary)
    yield { type: 'itinerary', id: plan.itineraryId, itinerary }
  }

  yield { type: 'done' }
}

// --------------------------------------------------------------------------- chat (backend real)

/** Lee el SSE del backend y lo convierte en ChatEvent. */
async function* streamFromBackend(
  input: string,
  conversationId: string | undefined,
  signal?: AbortSignal,
): AsyncGenerator<ChatEvent> {
  const res = await fetch(`${API_BASE}/api/chat/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await getAuthHeaders()) },
    body: JSON.stringify({ message: input, conversationId }),
    signal,
  })
  if (!res.ok || !res.body) {
    throw new Error(`El backend respondió ${res.status}`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    let boundary = buffer.indexOf('\n\n')
    while (boundary !== -1) {
      const rawEvent = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      boundary = buffer.indexOf('\n\n')

      const data = rawEvent
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('\n')
      if (!data) continue

      let event: ChatEvent
      try {
        event = JSON.parse(data) as ChatEvent
      } catch {
        continue
      }

      if (event.type === 'error') {
        throw new Error(event.message || 'Error del agente')
      }
      if (event.type === 'itinerary' && event.itinerary) {
        remember(event.itinerary)
      }
      yield event
    }
  }
}

/**
 * Punto de entrada único del chat.
 * Si el backend está disponible usa el agente real; si no, el mock (solo si está permitido).
 */
export async function* streamAssistantReply(
  input: string,
  signal?: AbortSignal,
  conversationId?: string,
): AsyncGenerator<ChatEvent> {
  if (!demoFallbackEnabled && !(await isBackendOnline())) {
    throw new Error('Sin conexión con el backend')
  }
  if (await isBackendOnline()) {
    let emitted = false
    try {
      for await (const event of streamFromBackend(input, conversationId, signal)) {
        emitted = true
        yield event
      }
      return
    } catch (error) {
      if (signal?.aborted) return
      if (emitted) throw error
      // Falló antes de emitir nada: marcamos backend caído y probamos el mock
      console.warn('[guia-local] backend no disponible, usando mock:', error)
      healthCache = { at: Date.now(), ok: false }
    }
  }
  yield* streamFromMock(input, signal)
}

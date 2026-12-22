import {
  ArrowUp,
  ArrowUpRight,
  Bot,
  Check,
  Compass,
  FileText,
  History,
  Loader2,
  LogIn,
  MapPin,
  Pencil,
  RefreshCw,
  Square,
  WifiOff,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { getAccessToken, initAuth, login, logout, register } from '../auth/auth'
import ChatSidebar, { type BackendMode } from '../components/ChatSidebar'
import ItineraryCard from '../components/ItineraryCard'
import RichText from '../components/RichText'
import { WELCOME_CHIPS } from '../data/mock'
import {
  createConversation,
  deleteConversation,
  demoFallbackEnabled,
  fetchConversation,
  fetchMe,
  getItinerary,
  isBackendOnline,
  listConversations,
  renameConversation,
  streamAssistantReply,
} from '../services/api'
import type { Citation, ConversationSummary, Me, Message, ToolActivity } from '../types'

const AGENT_LABELS: Record<string, string> = {
  guia: 'Guía local',
  actualidad: 'Actualidad',
  mixto: 'Guía + actualidad',
  ruta: 'Rutas',
  alcance: 'Fuera de alcance',
  seguridad: 'Seguridad',
}

function agentLabelFor(agent?: string): string | undefined {
  if (!agent) return undefined
  return AGENT_LABELS[agent] ?? agent
}

function ToolChips({ tools, agentLabel }: { tools: ToolActivity[]; agentLabel?: string }) {
  if (tools.length === 0 && !agentLabel) return null
  return (
    <div className="mb-2.5 flex flex-wrap items-center gap-2">
      {agentLabel && (
        <span
          className="animate-fade-in inline-flex items-center gap-1.5 rounded-full border border-forest/20 bg-forest/10 px-2.5 py-1 text-[11px] font-semibold text-forest"
          title="Especialista que respondió"
        >
          <Bot className="h-3.5 w-3.5" />
          {agentLabel}
        </span>
      )}
      {tools.map((tool) => (
        <span
          key={tool.id}
          className={`animate-fade-in inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
            tool.status === 'running'
              ? 'border-terracotta/30 bg-terracotta/10 text-terracotta-deep'
              : 'border-ink/10 bg-cream text-ink-soft'
          }`}
        >
          {tool.status === 'running' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Check className="h-3.5 w-3.5 text-forest-light" />
          )}
          {tool.tool && (
            <code
              className={`rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold ${
                tool.status === 'running'
                  ? 'bg-terracotta/15 text-terracotta-deep'
                  : 'bg-ink/[0.06] text-ink'
              }`}
            >
              {tool.tool}
            </code>
          )}
          {tool.label}
        </span>
      ))}
    </div>
  )
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function safeHttpUrl(url: string | undefined): string | null {
  if (!url) return null
  return /^https?:\/\//i.test(url) ? url : null
}

function CitationList({ citations }: { citations: Citation[] }) {
  if (citations.length === 0) return null
  return (
    <section
      aria-label="Fuentes"
      className="mt-4 rounded-2xl border border-ink/10 bg-cream px-4 py-3"
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-terracotta">
        Fuentes
      </p>
      <ul className="mt-2 space-y-1.5">
        {citations.slice(0, 6).map((citation, index) => {
          const href = safeHttpUrl(citation.url)
          const host = href ? hostOf(href) : null
          const label =
            citation.filename?.trim() ||
            citation.title?.trim() ||
            host ||
            `Fuente ${index + 1}`
          const key = citation.url ?? citation.file_id ?? citation.filename ?? String(index)
          return (
            <li key={key} className="flex items-start gap-2 text-[13px] leading-snug">
              <span
                aria-hidden
                className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-terracotta/70"
              />
              {href ? (
                <span className="min-w-0">
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-words font-medium text-ink underline decoration-ink/25 underline-offset-2 transition-colors hover:text-terracotta hover:decoration-terracotta"
                  >
                    {label}
                  </a>
                  {host && label.toLowerCase() !== host.toLowerCase() && (
                    <span className="ml-1.5 break-all text-xs text-ink-soft/65">{host}</span>
                  )}
                </span>
              ) : (
                <span className="flex min-w-0 items-start gap-1.5 text-ink-soft">
                  <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-terracotta" />
                  <span className="break-words">{label}</span>
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function ConversationSkeleton() {
  return (
    <div className="space-y-8" role="status" aria-live="polite">
      <div className="flex justify-end">
        <div className="h-11 w-2/5 animate-pulse rounded-2xl rounded-br-md bg-ink/[0.10]" />
      </div>
      <div className="flex gap-3">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-forest/25">
          <Compass className="h-4 w-4 text-cream/70" />
        </span>
        <div className="min-w-0 flex-1 animate-pulse space-y-2.5 pt-1.5">
          <div className="h-3.5 w-11/12 rounded-full bg-ink/[0.08]" />
          <div className="h-3.5 w-10/12 rounded-full bg-ink/[0.08]" />
          <div className="h-3.5 w-7/12 rounded-full bg-ink/[0.08]" />
        </div>
      </div>
      <div className="flex justify-end">
        <div className="h-11 w-1/3 animate-pulse rounded-2xl rounded-br-md bg-ink/[0.08]" />
      </div>
      <div className="flex gap-3">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-forest/25">
          <Compass className="h-4 w-4 text-cream/70" />
        </span>
        <div className="min-w-0 flex-1 animate-pulse space-y-2.5 pt-1.5">
          <div className="h-3.5 w-10/12 rounded-full bg-ink/[0.08]" />
          <div className="h-3.5 w-8/12 rounded-full bg-ink/[0.08]" />
        </div>
      </div>
      <p className="flex items-center justify-center gap-2 pt-1 text-xs text-ink-soft/70">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-ink/15 border-t-terracotta" />
        Cargando conversación…
      </p>
    </div>
  )
}

function ItinerarySkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mt-4 overflow-hidden rounded-2xl border border-ink/10 bg-cream shadow-[0_18px_40px_-26px_rgba(27,42,35,0.55)]"
    >
      <div className="h-1.5 w-full animate-pulse bg-[linear-gradient(90deg,var(--color-terracotta)_0%,var(--color-ochre)_45%,var(--color-forest)_100%)] opacity-60" />
      <div className="p-5">
        <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-terracotta">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Ruta propuesta · preparando…
        </p>
        <div className="mt-3 flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-terracotta/10 text-terracotta">
            <MapPin className="h-4 w-4 animate-bounce" />
          </span>
          <div className="min-w-0">
            <p className="font-display text-lg font-semibold leading-snug text-ink">
              Estamos armando tu ruta…
            </p>
            <p className="text-sm leading-relaxed text-ink-soft/75">
              Eligiendo paradas, tiempos y coordenadas para tu mapa. Puede tardar unos
              segundos.
            </p>
          </div>
        </div>
        <div className="mt-4 animate-pulse space-y-2.5" aria-hidden>
          <div className="h-3.5 w-4/5 rounded-full bg-ink/[0.08]" />
          <div className="flex gap-1.5">
            <span className="h-5 w-16 rounded-full bg-ink/[0.07]" />
            <span className="h-5 w-20 rounded-full bg-ink/[0.07]" />
            <span className="h-5 w-14 rounded-full bg-ink/[0.07]" />
            <span className="h-5 w-16 rounded-full bg-ink/[0.07]" />
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-dashed border-ink/15 pt-3">
            <div className="flex gap-4">
              <span className="h-3 w-20 rounded-full bg-ink/[0.08]" />
              <span className="h-3 w-28 rounded-full bg-ink/[0.08]" />
            </div>
            <span className="h-8 w-24 rounded-full bg-ink/[0.08]" />
          </div>
        </div>
      </div>
    </div>
  )
}

function ThinkingDots() {
  return (
    <span className="inline-flex items-center gap-1.5 py-1.5" aria-label="Escribiendo">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="animate-bounce-dot h-2 w-2 rounded-full bg-terracotta"
          style={{ animationDelay: `${i * 0.16}s` }}
        />
      ))}
    </span>
  )
}

/**
 * Chat con historial: barra lateral de conversaciones guardadas en PostgreSQL.
 * Si el backend no está disponible, funciona como chat único en modo demo.
 */
export default function Chat() {
  const [messages, setMessages] = useState<Message[]>([])
  const [streaming, setStreaming] = useState(false)
  const [input, setInput] = useState('')
  const [mode, setMode] = useState<BackendMode>('checking')
  const [me, setMe] = useState<Me | null>(null)
  const [conversations, setConversations] = useState<ConversationSummary[] | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [loadingConversation, setLoadingConversation] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [editingTitle, setEditingTitle] = useState<string | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [loggedIn, setLoggedIn] = useState(false)
  const [sessionNonce, setSessionNonce] = useState(0)
  const [loginMode, setLoginMode] = useState<'login' | 'register'>('login')
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginName, setLoginName] = useState('')
  const [loginError, setLoginError] = useState<string | null>(null)
  const [loginBusy, setLoginBusy] = useState(false)

  const abortRef = useRef<AbortController | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const loadSeqRef = useRef(0)
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  // Conversación a abrir al entrar por enlace directo (/chat?c=<id>)
  const initialConvRef = useRef<string | null>(searchParams.get('c'))

  const activeConversation = conversations?.find((c) => c.id === activeId) ?? null
  const lastMessage = messages[messages.length - 1]

  const updateMessage = useCallback(
    (msgId: string, updater: (m: Message) => Message) => {
      setMessages((prev) => prev.map((m) => (m.id === msgId ? updater(m) : m)))
    },
    [],
  )

  const stop = useCallback(() => {
    abortRef.current?.abort()
  }, [])

  // Carga inicial: ¿backend disponible? -> sesión (JWT propio) -> usuario + historial
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const ok = await isBackendOnline(true)
      if (cancelled) return
      if (!ok) {
        setMode(demoFallbackEnabled ? 'mock' : 'offline')
        setConversations(null)
        setAuthReady(true)
        setLoggedIn(true)
        return
      }
      setMode('online')

      await initAuth()
      if (cancelled) return
      setAuthReady(true)
      if (!getAccessToken()) {
        setLoggedIn(false)
        setConversations(null)
        return
      }
      setLoggedIn(true)

      const [meData, list] = await Promise.all([fetchMe(), listConversations()])
      if (cancelled) return
      if (!meData) {
        // El backend rechazó la sesión (token inválido o caducado): pedir login de nuevo
        logout()
        setLoggedIn(false)
        setMe(null)
        setConversations(null)
        return
      }
      setMe(meData)
      setConversations(list ?? [])

      // Si venimos de una ruta ("Volver al chat" -> /chat?c=<id>), abrir esa conversación
      const initial = initialConvRef.current
      const listNow = list ?? []
      if (initial && listNow.some((c) => c.id === initial)) {
        const data = await fetchConversation(initial)
        if (!cancelled && data) {
          setActiveId(initial)
          setMessages(data.messages)
          setConversations((prev) =>
            prev ? prev.map((c) => (c.id === initial ? data.conversation : c)) : prev,
          )
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [sessionNonce])

  const handleAuthSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault()
      if (loginBusy) return
      setLoginError(null)
      setLoginBusy(true)
      try {
        if (loginMode === 'register') {
          await register(loginEmail.trim(), loginPassword, loginName.trim() || undefined)
        } else {
          await login(loginEmail.trim(), loginPassword)
        }
        setLoginPassword('')
        setSessionNonce((n) => n + 1)
      } catch (error) {
        setLoginError(
          error instanceof Error ? error.message : 'No se pudo completar el inicio de sesión.',
        )
      } finally {
        setLoginBusy(false)
      }
    },
    [loginBusy, loginMode, loginEmail, loginPassword, loginName],
  )

  const handleLogout = useCallback(() => {
    abortRef.current?.abort()
    logout()
    setLoggedIn(false)
    setMe(null)
    setConversations(null)
    setActiveId(null)
    setMessages([])
    setLoginMode('login')
  }, [])

  // Abortar stream al desmontar
  useEffect(() => {
    return () => {
      abortRef.current?.abort()
    }
  }, [])

  // Autoscroll
  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      block: 'end',
      behavior: lastMessage?.pending ? 'auto' : 'smooth',
    })
  }, [messages.length, lastMessage?.content, lastMessage?.pending])

  const newConversation = useCallback(() => {
    abortRef.current?.abort()
    loadSeqRef.current += 1
    setActiveId(null)
    setMessages([])
    setInput('')
    setLoadingConversation(false)
    setSidebarOpen(false)
    setEditingTitle(null)
    navigate('/chat', { replace: true })
  }, [navigate])

  const selectConversation = useCallback(async (id: string) => {
    abortRef.current?.abort()
    setSidebarOpen(false)
    setEditingTitle(null)
    const seq = ++loadSeqRef.current
    // Feedback inmediato: URL, título, selección en el sidebar y skeleton de mensajes
    navigate(`/chat?c=${encodeURIComponent(id)}`, { replace: true })
    setActiveId(id)
    setMessages([])
    setLoadingConversation(true)
    const data = await fetchConversation(id)
    if (seq !== loadSeqRef.current) return
    setLoadingConversation(false)
    if (data) {
      setMessages(data.messages)
      setConversations((prev) =>
        prev ? prev.map((c) => (c.id === id ? data.conversation : c)) : prev,
      )
    }
  }, [navigate])

  const handleDelete = useCallback(
    async (id: string) => {
      const ok = await deleteConversation(id)
      if (!ok) return
      setConversations((prev) => (prev ? prev.filter((c) => c.id !== id) : prev))
      if (activeId === id) {
        abortRef.current?.abort()
        loadSeqRef.current += 1
        setActiveId(null)
        setMessages([])
        setEditingTitle(null)
        navigate('/chat', { replace: true })
      }
    },
    [activeId, navigate],
  )

  async function commitTitle() {
    if (!activeId || editingTitle === null) return
    const title = editingTitle.trim()
    setEditingTitle(null)
    if (!title) return
    const updated = await renameConversation(activeId, title)
    if (updated) {
      setConversations((prev) =>
        prev ? prev.map((c) => (c.id === updated.id ? updated : c)) : prev,
      )
    }
  }

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim()
      if (!text || streaming) return

      // 1) Si hay backend y aún no hay conversación, la creamos en la BD
      let convId = activeId
      let backendConversation = mode === 'online'
      if (mode === 'online' && !convId) {
        const title = text.length > 48 ? `${text.slice(0, 48).trimEnd()}…` : text
        const created = await createConversation(title)
        if (created) {
          convId = created.id
          setConversations((prev) => [created, ...(prev ?? [])])
          setActiveId(created.id)
          navigate(`/chat?c=${encodeURIComponent(created.id)}`, { replace: true })
        } else if (demoFallbackEnabled) {
          // El backend dejó de responder: seguimos en modo demo (solo si está permitido)
          backendConversation = false
          setMode('mock')
          setConversations(null)
          setMe(null)
        } else {
          // Sin backend no hay chat: mostramos el aviso de sin conexión
          setMode('offline')
          setConversations(null)
          return
        }
      }
      if (!convId) convId = `local-${crypto.randomUUID()}`

      const userMsg: Message = {
        id: crypto.randomUUID(),
        role: 'user',
        content: text,
      }
      const assistantMsg: Message = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: '',
        tools: [],
        pending: true,
      }

      setMessages((prev) => [...prev, userMsg, assistantMsg])
      setStreaming(true)
      const controller = new AbortController()
      abortRef.current = controller

      try {
        for await (const ev of streamAssistantReply(text, controller.signal, convId)) {
          if (ev.type === 'agent') {
            updateMessage(assistantMsg.id, (m) => ({
              ...m,
              agent: ev.agent,
              agentLabel: ev.label,
            }))
          } else if (ev.type === 'tool_start') {
            updateMessage(assistantMsg.id, (m) => ({
              ...m,
              tools: [
                ...(m.tools ?? []),
                { id: ev.id, tool: ev.tool, label: ev.label, status: 'running' },
              ],
            }))
          } else if (ev.type === 'tool_done') {
            updateMessage(assistantMsg.id, (m) => ({
              ...m,
              tools: (m.tools ?? []).map((t) =>
                t.id === ev.id ? { ...t, status: 'done' } : t,
              ),
            }))
          } else if (ev.type === 'token') {
            updateMessage(assistantMsg.id, (m) => ({
              ...m,
              content: m.content + ev.value,
            }))
          } else if (ev.type === 'citations') {
            updateMessage(assistantMsg.id, (m) => ({ ...m, citations: ev.items }))
          } else if (ev.type === 'itinerary_start') {
            updateMessage(assistantMsg.id, (m) => ({ ...m, itineraryLoading: true }))
          } else if (ev.type === 'itinerary') {
            updateMessage(assistantMsg.id, (m) => ({
              ...m,
              itineraryId: ev.id,
              itineraryLoading: false,
            }))
          } else if (ev.type === 'done') {
            updateMessage(assistantMsg.id, (m) => ({
              ...m,
              pending: false,
              itineraryLoading: false,
            }))
          }
        }
      } catch {
        // abortado o error del backend: el mensaje se cierra en el finally
      } finally {
        updateMessage(assistantMsg.id, (m) => ({
          ...m,
          pending: false,
          itineraryLoading: false,
        }))
        setStreaming(false)
        abortRef.current = null
        // Refrescar el historial (orden por updated_at y estado real guardado)
        if (backendConversation) {
          const list = await listConversations()
          if (list) setConversations(list)
        }
      }
    },
    [activeId, mode, navigate, streaming, updateMessage],
  )

  function submit() {
    const text = input
    if (!text.trim() || streaming) return
    setInput('')
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
    void send(text)
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    submit()
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }

  // Backend caído y modo demo no permitido: aviso claro en vez de simular respuestas
  if (mode === 'offline') {
    return (
      <main className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-4xl flex-col items-center justify-center px-4 py-12 text-center">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-terracotta/12 text-terracotta">
          <WifiOff className="h-6 w-6" />
        </span>
        <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.24em] text-terracotta">
          Sin conexión
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          No puedo hablar con el backend
        </h1>
        <p className="mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
          El chat necesita la API (FastAPI + PostgreSQL + el modelo configurado). Comprueba que
          el backend, la base de datos y SearXNG estén levantados y vuelve a intentarlo.
        </p>
        <pre className="mt-5 overflow-x-auto rounded-2xl border border-ink/10 bg-cream px-4 py-3 text-left font-mono text-[12px] leading-relaxed text-ink-soft">
          docker compose up -d db searxng{`\n`}cd backend &amp;&amp; ../.venv/bin/uvicorn app.main:app --port 8000
        </pre>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-ink px-5 py-2.5 text-sm font-semibold text-cream transition-colors hover:bg-forest"
        >
          <RefreshCw className="h-4 w-4" />
          Reintentar
        </button>
        <p className="mt-4 text-xs text-ink-soft/65">
          Mientras tanto puedes ver{' '}
          <Link to="/agente" className="hover:text-terracotta">El agente</Link> o{' '}
          <Link to="/sistema" className="hover:text-terracotta">Sistema</Link>.
        </p>
      </main>
    )
  }

  // Esperando la primera comprobación de sesión
  if (!authReady && mode !== 'mock') {
    return (
      <main className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-4xl flex-col items-center justify-center px-4">
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-ink/15 border-t-terracotta" />
        <p className="mt-4 text-sm text-ink-soft">Comprobando tu sesión…</p>
      </main>
    )
  }

  // Puerta de login propia: email + contraseña contra nuestro backend
  if (authReady && !loggedIn && mode === 'online') {
    const isRegister = loginMode === 'register'
    return (
      <main className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-4xl flex-col items-center justify-center px-4 py-12">
        <div className="animate-fade-up w-full max-w-md overflow-hidden rounded-3xl border border-ink/10 bg-cream shadow-[0_28px_60px_-36px_rgba(27,42,35,0.55)]">
          <div className="h-1.5 w-full bg-[linear-gradient(90deg,var(--color-terracotta)_0%,var(--color-ochre)_45%,var(--color-forest)_100%)]" />
          <div className="p-7 sm:p-8">
            <div className="text-center">
              <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-forest text-cream">
                <Compass className="h-6 w-6" />
              </span>
              <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.24em] text-terracotta">
                Guía Local · Lima
              </p>
              <h1 className="mt-2 font-display text-3xl font-semibold leading-tight tracking-tight text-ink">
                {isRegister ? (
                  <>
                    Crea tu cuenta y{' '}
                    <span className="italic text-terracotta">arma tu ruta</span>
                  </>
                ) : (
                  <>
                    Inicia sesión para{' '}
                    <span className="italic text-terracotta">armar tu ruta</span>
                  </>
                )}
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-ink-soft">
                Tu historial de conversaciones y tus rutas quedan guardados con tu cuenta.
              </p>
            </div>

            <form onSubmit={(e) => void handleAuthSubmit(e)} className="mt-6 space-y-3 text-left">
              {isRegister && (
                <label className="block">
                  <span className="text-xs font-medium text-ink-soft">Nombre</span>
                  <input
                    type="text"
                    value={loginName}
                    onChange={(e) => setLoginName(e.target.value)}
                    autoComplete="name"
                    maxLength={120}
                    placeholder="¿Cómo te llamamos?"
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-paper px-3.5 py-2.5 text-sm text-ink outline-none transition-colors focus:border-terracotta/60"
                  />
                </label>
              )}
              <label className="block">
                <span className="text-xs font-medium text-ink-soft">Email</span>
                <input
                  type="email"
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="tu@email.com"
                  className="mt-1 w-full rounded-xl border border-ink/15 bg-paper px-3.5 py-2.5 text-sm text-ink outline-none transition-colors focus:border-terracotta/60"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-ink-soft">Contraseña</span>
                <input
                  type="password"
                  required
                  minLength={isRegister ? 8 : 1}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  autoComplete={isRegister ? 'new-password' : 'current-password'}
                  placeholder={isRegister ? 'Mínimo 8 caracteres' : 'Tu contraseña'}
                  className="mt-1 w-full rounded-xl border border-ink/15 bg-paper px-3.5 py-2.5 text-sm text-ink outline-none transition-colors focus:border-terracotta/60"
                />
              </label>
              {loginError && (
                <p
                  role="alert"
                  className="rounded-xl border border-terracotta/30 bg-terracotta/10 px-3 py-2 text-xs leading-relaxed text-terracotta-deep"
                >
                  {loginError}
                </p>
              )}
              <button
                type="submit"
                disabled={loginBusy}
                className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-ink px-5 py-3 text-sm font-semibold text-cream transition-colors hover:bg-forest disabled:opacity-60"
              >
                <LogIn className="h-4 w-4" />
                {loginBusy
                  ? 'Un momento…'
                  : isRegister
                    ? 'Crear cuenta'
                    : 'Iniciar sesión'}
              </button>
            </form>
            <p className="mt-4 text-center text-xs leading-relaxed text-ink-soft/75">
              {isRegister ? '¿Ya tienes cuenta?' : '¿Primera vez por aquí?'}{' '}
              <button
                type="button"
                onClick={() => {
                  setLoginMode(isRegister ? 'login' : 'register')
                  setLoginError(null)
                }}
                className="font-medium text-terracotta underline-offset-2 hover:underline"
              >
                {isRegister ? 'Inicia sesión' : 'Crea tu cuenta'}
              </button>
            </p>
            <p className="mt-4 text-center text-[11px] text-ink-soft/60">
              Autenticación propia · contraseña cifrada con scrypt y sesión JWT
            </p>
          </div>
        </div>
        <div className="mt-5 flex items-center gap-3 text-xs text-ink-soft/70">
          <Link to="/agente" className="transition-colors hover:text-terracotta">
            El agente
          </Link>
          <span>·</span>
          <Link to="/sistema" className="transition-colors hover:text-terracotta">
            Sistema
          </Link>
        </div>
      </main>
    )
  }

  return (
    <main className="mx-auto flex h-[calc(100dvh-4rem)] w-full max-w-6xl">
      {/* Sidebar (escritorio) */}
      <aside className="hidden w-72 shrink-0 border-r border-ink/10 md:block">
        <ChatSidebar
          mode={mode}
          me={me}
          conversations={conversations}
          activeId={activeId}
          onNew={newConversation}
          onSelect={(id) => void selectConversation(id)}
          onDelete={(id) => void handleDelete(id)}
          onLogout={loggedIn && mode === 'online' ? handleLogout : undefined}
        />
      </aside>

      {/* Drawer del historial (móvil) */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-ink/35"
            onClick={() => setSidebarOpen(false)}
            aria-label="Cerrar historial"
          />
          <div className="absolute inset-y-0 left-0 w-72 shadow-[0_20px_60px_-20px_rgba(27,42,35,0.7)]">
            <ChatSidebar
              mode={mode}
              me={me}
              conversations={conversations}
              activeId={activeId}
              onNew={newConversation}
              onSelect={(id) => void selectConversation(id)}
              onDelete={(id) => void handleDelete(id)}
              onClose={() => setSidebarOpen(false)}
              onLogout={loggedIn && mode === 'online' ? handleLogout : undefined}
              opaque
            />
          </div>
        </div>
      )}

      {/* Chat */}
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-ink/10 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-ink/15 text-ink-soft transition-colors hover:text-ink md:hidden"
              aria-label="Abrir historial"
            >
              <History className="h-4 w-4" />
            </button>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-forest text-cream">
              <Compass className="h-4 w-4" />
            </span>
            <div className="min-w-0 leading-tight">
              {editingTitle !== null && activeId ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void commitTitle()
                  }}
                  className="flex items-center"
                >
                  <input
                    autoFocus
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onBlur={() => void commitTitle()}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setEditingTitle(null)
                    }}
                    aria-label="Título de la conversación"
                    className="w-52 rounded-md border border-ink/15 bg-cream px-2 py-0.5 text-sm font-semibold text-ink outline-none focus:border-terracotta/60"
                  />
                </form>
              ) : (
                <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                  <span className="truncate">
                    {activeConversation ? activeConversation.title : 'Guía local'}
                  </span>
                  {activeConversation && mode === 'online' && (
                    <button
                      type="button"
                      onClick={() => setEditingTitle(activeConversation.title)}
                      className="shrink-0 text-ink-soft/50 transition-colors hover:text-terracotta"
                      aria-label="Renombrar conversación"
                      title="Renombrar conversación"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                </p>
              )}
              <p className="truncate text-[11px] text-ink-soft/70">
                Lima, Perú{activeConversation ? ' · conversación guardada' : ''}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full border border-ink/10 bg-cream px-3 py-1 text-[11px] font-medium text-ink-soft sm:inline-flex">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  mode === 'online'
                    ? 'bg-forest-light'
                    : mode === 'mock'
                      ? 'bg-ochre'
                      : 'bg-ink/25'
                }`}
              />
              {mode === 'online'
                ? 'Conectado al agente'
                : mode === 'mock'
                  ? 'Modo demo'
                  : 'Comprobando…'}
            </span>
            <Link
              to="/agente"
              className="inline-flex items-center gap-1 rounded-full border border-ink/15 bg-cream px-3 py-1.5 text-xs font-medium text-ink-soft transition-colors hover:border-terracotta/50 hover:text-terracotta"
            >
              El agente
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </header>

        {/* Mensajes */}
        <div className="flex-1 overflow-y-auto px-4 py-7 sm:px-6">
          <div className="mx-auto max-w-3xl">
            {loadingConversation ? (
              <ConversationSkeleton />
            ) : messages.length === 0 ? (
              <div className="animate-fade-up mx-auto max-w-xl pt-8 text-center sm:pt-14">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-terracotta/12 text-terracotta">
                  <Compass className="h-6 w-6" />
                </span>
                <h1 className="mt-5 font-display text-3xl font-semibold leading-tight tracking-tight text-ink sm:text-4xl">
                  ¿Qué te provoca hacer
                  <br />
                  <span className="italic text-terracotta">en Lima?</span>
                </h1>
                <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
                  Cuéntame cuántos días tienes y a qué le entras: mercados, ceviche, historia
                  o simplemente caminar frente al mar.
                </p>
                <div className="mt-7 flex flex-wrap justify-center gap-2">
                  {WELCOME_CHIPS.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => void send(chip.prompt)}
                      disabled={streaming}
                      className="rounded-full border border-ink/15 bg-cream px-4 py-2 text-sm font-medium text-ink transition-all hover:-translate-y-0.5 hover:border-terracotta/50 hover:text-terracotta disabled:opacity-50"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-7">
                {messages.map((msg) =>
                  msg.role === 'user' ? (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-ink px-4 py-3 text-[15px] leading-relaxed text-cream shadow-[0_10px_24px_-16px_rgba(27,42,35,0.8)]">
                        {msg.content}
                      </div>
                    </div>
                  ) : (
                    <div key={msg.id} className="animate-fade-up flex gap-3">
                      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-forest text-cream">
                        <Compass className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <ToolChips
                          tools={msg.tools ?? []}
                          agentLabel={msg.agentLabel ?? agentLabelFor(msg.agent)}
                        />

                        {msg.content ? (
                          <div>
                            <RichText text={msg.content} />
                            {msg.pending && (
                              <span className="ml-0.5 inline-block h-4 w-[2px] animate-blink bg-terracotta align-middle" />
                            )}
                            {msg.pending &&
                              !(msg.tools ?? []).some((t) => t.status === 'running') && (
                                <p
                                  role="status"
                                  aria-live="polite"
                                  className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-ink-soft/75"
                                >
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-terracotta" />
                                  {!(msg.agentLabel ?? msg.agent) && (msg.tools?.length ?? 0) === 0
                                    ? 'Supervisor eligiendo agente…'
                                    : (msg.tools?.length ?? 0) > 0
                                      ? 'Revisando resultados y redactando…'
                                      : 'Pensando…'}
                                </p>
                              )}
                          </div>
                        ) : msg.pending ? (
                          <div className="flex items-center gap-2.5">
                            <ThinkingDots />
                            <span className="text-xs font-medium text-ink-soft/70">
                              {(msg.tools ?? []).some((t) => t.status === 'running')
                                ? 'Ejecutando herramienta…'
                                : !(msg.agentLabel ?? msg.agent) && (msg.tools?.length ?? 0) === 0
                                  ? 'Supervisor eligiendo agente…'
                                  : (msg.tools?.length ?? 0) > 0
                                    ? 'Revisando resultados y redactando…'
                                    : 'Pensando…'}
                            </span>
                          </div>
                        ) : (
                          <p className="text-sm italic text-ink-soft/70">
                            Respuesta detenida.
                          </p>
                        )}

                        {msg.citations && msg.citations.length > 0 && (
                          <CitationList citations={msg.citations} />
                        )}

                        {msg.itineraryLoading && !msg.itineraryId && <ItinerarySkeleton />}

                        {msg.itineraryId && (() => {
                          const itinerary = getItinerary(msg.itineraryId)
                          if (!itinerary) return null
                          return (
                            <div className="mt-4">
                              <ItineraryCard itinerary={itinerary} />
                            </div>
                          )
                        })()}
                      </div>
                    </div>
                  ),
                )}
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Input */}
        <div className="shrink-0 border-t border-ink/10 bg-paper/90 px-4 py-3.5 backdrop-blur sm:px-6">
          <div className="mx-auto max-w-3xl">
            <form
              onSubmit={onSubmit}
              className="flex items-end gap-2 rounded-2xl border border-ink/15 bg-cream p-2 shadow-[0_14px_30px_-22px_rgba(27,42,35,0.6)] transition focus-within:border-terracotta/50"
            >
              <label htmlFor="chat-input" className="sr-only">
                Escribe tu mensaje
              </label>
              <textarea
                id="chat-input"
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value)
                  const el = e.currentTarget
                  el.style.height = 'auto'
                  el.style.height = `${Math.min(el.scrollHeight, 160)}px`
                }}
                onKeyDown={onKeyDown}
                placeholder="Pregúntale al guía local…"
                className="max-h-40 min-w-0 flex-1 resize-none bg-transparent px-3 py-2 text-[15px] leading-relaxed outline-none placeholder:text-ink-soft/50"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={stop}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-ink text-cream transition-colors hover:bg-ink-soft"
                  aria-label="Detener respuesta"
                >
                  <Square className="h-4 w-4 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-terracotta text-cream transition-colors hover:bg-terracotta-deep disabled:cursor-not-allowed disabled:opacity-35"
                  aria-label="Enviar mensaje"
                >
                  <ArrowUp className="h-5 w-5" />
                </button>
              )}
            </form>
            <p className="mt-2 text-center text-[11px] text-ink-soft/60">
              {mode === 'online'
                ? 'Conectado al agente guia-local · modelo y tools agnósticos · historial en PostgreSQL.'
                : mode === 'mock'
                  ? 'Modo demo activado (VITE_DEMO_FALLBACK=true): respuestas simuladas, sin historial.'
                  : 'Comprobando conexión con el backend…'}
            </p>
          </div>
        </div>
      </section>
    </main>
  )
}

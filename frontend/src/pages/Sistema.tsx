import {
  Check,
  Clock,
  Cloud,
  Database,
  Layers,
  Monitor,
  Rocket,
  Server,
  ShieldCheck,
  Sparkles,
  Workflow,
} from 'lucide-react'
import { useEffect, useState, type ComponentType } from 'react'
import ArchitectureDiagram from '../components/ArchitectureDiagram'
import DatabaseDiagram from '../components/DatabaseDiagram'
import { fetchAgentInfo } from '../services/api'
import type { AgentInfo } from '../types'

type Status = 'local' | 'prod' | 'planned'

const STATUS_META: Record<
  Status,
  { label: string; badge: string; dot: string }
> = {
  local: {
    label: 'Funcionando en local',
    badge: 'border-forest/20 bg-forest/10 text-forest',
    dot: 'bg-forest-light',
  },
  prod: {
    label: 'En producción',
    badge: 'border-terracotta/25 bg-terracotta/10 text-terracotta-deep',
    dot: 'bg-terracotta',
  },
  planned: {
    label: 'Siguiente · pendiente',
    badge: 'border-ink/15 bg-ink/5 text-ink-soft',
    dot: 'bg-ink/30',
  },
}

interface StackItem {
  name: string
  status: Status
}

interface Layer {
  id: string
  title: string
  icon: ComponentType<{ className?: string }>
  status: Status
  lead: string
  items: StackItem[]
}

const LAYERS: Layer[] = [
  {
    id: 'frontend',
    title: 'Frontend · lo que ves',
    icon: Monitor,
    status: 'local',
    lead: 'Aplicación de una sola página: chat con streaming, historial, página del agente, detalle de ruta con mapa y página del sistema.',
    items: [
      { name: 'React 19', status: 'local' },
      { name: 'TypeScript', status: 'local' },
      { name: 'Vite 8', status: 'local' },
      { name: 'Tailwind CSS v4', status: 'local' },
      { name: 'React Router 7', status: 'local' },
      { name: 'Leaflet + OpenStreetMap', status: 'local' },
      { name: 'lucide-react', status: 'local' },
      { name: 'Login propio + JWT', status: 'local' },
    ],
  },
  {
    id: 'identity',
    title: 'Identidad · quién eres',
    icon: ShieldCheck,
    status: 'local',
    lead: 'Sin proveedores de identidad: email y contraseña con hash scrypt y sal aleatoria en PostgreSQL. La sesión es un JWT HS256 firmado con AUTH_SECRET; el frontend lo envía como Bearer y FastAPI lo valida en cada petición.',
    items: [
      { name: 'Email + contraseña (scrypt + salt)', status: 'local' },
      { name: 'JWT HS256 firmado con AUTH_SECRET', status: 'local' },
      { name: 'Validación en el backend (exp, iat, sub)', status: 'local' },
      { name: 'Todas las consultas filtran por user_id', status: 'local' },
    ],
  },
  {
    id: 'backend',
    title: 'Backend · el cerebro de la app',
    icon: Server,
    status: 'local',
    lead: 'API FastAPI: chat por SSE, historial, loop de tool calling, filtro del bloque itinerario y persistencia. Habla con cualquier API compatible con OpenAI (OpenRouter, Ollama, vLLM…) cambiando variables de entorno.',
    items: [
      { name: 'Python 3.13', status: 'local' },
      { name: 'FastAPI + Uvicorn', status: 'local' },
      { name: 'Pydantic', status: 'local' },
      { name: 'SQLAlchemy 2', status: 'local' },
      { name: 'Alembic (migraciones)', status: 'local' },
      { name: 'openai SDK (API compatible OpenAI)', status: 'local' },
      { name: 'httpx (SearXNG / web)', status: 'local' },
      { name: 'PyJWT (sesión propia)', status: 'local' },
    ],
  },
  {
    id: 'data',
    title: 'Datos · tu historial y la guía indexada',
    icon: Database,
    status: 'local',
    lead: 'PostgreSQL + pgvector guarda usuarios, conversaciones, mensajes (tools, fuentes, latencia y estado), itinerarios y los fragmentos de la guía local indexados para file_search. Todo se consulta filtrando por user_id.',
    items: [
      { name: 'PostgreSQL 16 + pgvector (Docker)', status: 'local' },
      { name: 'psycopg 3', status: 'local' },
      { name: 'users · conversations · messages', status: 'local' },
      { name: 'itineraries', status: 'local' },
      { name: 'documents · document_chunks', status: 'local' },
      { name: 'fastembed (ONNX en CPU)', status: 'local' },
    ],
  },
  {
    id: 'ai',
    title: 'Agente e IA · quien responde',
    icon: Sparkles,
    status: 'local',
    lead: 'Multiagente en LangGraph: un supervisor clasifica la intención (guía local, actualidad, ruta o mixto) y deriva a especialistas con prompts y tools propias. file_search es RAG local de la guía (pgvector); web_search usa SearXNG. Las rutas pasan por un pipeline investigador → redactor que produce el bloque itinerario JSON validado en backend.',
    items: [
      { name: 'Supervisor + especialistas (LangGraph)', status: 'local' },
      { name: 'DeepSeek · deepseek-flash (sin thinking en tools)', status: 'local' },
      { name: 'guia_agent · solo file_search', status: 'local' },
      { name: 'actualidad_agent · solo web_search', status: 'local' },
      { name: 'mixto_agent · file_search + web_search', status: 'local' },
      { name: 'rutas: investigador → redactor (itinerario JSON)', status: 'local' },
      { name: 'Máx. 1–3 tools por especialista y turno', status: 'local' },
    ],
  },
  {
    id: 'ops',
    title: 'Despliegue y operación',
    icon: Cloud,
    status: 'prod',
    lead: 'Todo el stack corre en Docker Compose (API + frontend estático, PostgreSQL/pgvector, SearXNG y Caddy) sobre un Droplet de DigitalOcean. El deploy es automático: push a main → CI → imagen en GHCR → SSH al servidor → migraciones y arranque. Sin servicios de IA de Azure, GCP o AWS.',
    items: [
      { name: 'Local: pnpm dev + uvicorn + docker compose', status: 'local' },
      { name: 'Docker Compose prod (db + searxng + app + caddy)', status: 'prod' },
      { name: 'Dockerfile multi-stage (frontend + API)', status: 'prod' },
      { name: 'Caddy · HTTPS automático + SSE sin buffering', status: 'prod' },
      { name: 'Droplet DigitalOcean · 2 vCPU / 4 GB / NYC2', status: 'prod' },
      { name: 'CI/CD: GitHub Actions → GHCR → SSH', status: 'prod' },
      { name: 'Backups diarios con pg_dump + cron 03:00', status: 'prod' },
    ],
  },
]

const FLOW = [
  {
    n: '01',
    title: 'Entras desde el navegador',
    text: 'React envía email y contraseña a /api/auth/login; el backend verifica el hash scrypt y devuelve un JWT.',
  },
  {
    n: '02',
    title: 'Pides algo en el chat',
    text: 'La SPA envía tu mensaje con el token (Bearer) y el id de la conversación. El backend valida el JWT y que la conversación sea tuya.',
  },
  {
    n: '03',
    title: 'Se guarda y se llama al modelo',
    text: 'PostgreSQL guarda tu mensaje; el backend reconstruye los últimos turnos y llama en streaming al modelo configurado.',
  },
  {
    n: '04',
    title: 'El agente usa sus tools',
    text: 'file_search consulta la guía local de Lima indexada en pgvector; web_search consulta SearXNG. El chat muestra el chip de cada tool.',
  },
  {
    n: '05',
    title: 'La respuesta vuelve por SSE',
    text: 'Los tokens se pintan al momento; el bloque itinerario se captura, se normaliza y se guarda como ruta. Las fuentes salen de las tools.',
  },
  {
    n: '06',
    title: 'Tu historial queda guardado',
    text: 'Mensaje, tools, fuentes, latencia y ruta se escriben en PostgreSQL. Al recargar, abres la conversación desde el sidebar y todo sigue ahí.',
  },
]

const PHASES = [
  { n: 'Fase 0', label: 'Frontend con datos simulados', state: 'done' },
  { n: 'Fase 1', label: 'Login propio con JWT y crear cuenta', state: 'done' },
  { n: 'Fase 2', label: 'Conversaciones + historial + SSE', state: 'done' },
  { n: 'Fase 3', label: 'Agente agnóstico: LangGraph + DeepSeek', state: 'done' },
  { n: 'Fase 4', label: 'Tools: file_search (pgvector) y web_search (SearXNG)', state: 'done' },
  { n: 'Fase 5', label: 'Rutas estructuradas (tarjeta + mapa)', state: 'done' },
  { n: 'Fase 6', label: 'Despliegue con Docker Compose', state: 'done' },
  { n: 'Fase 7', label: 'Servidor en producción + CI/CD (GHCR + VPS)', state: 'done' },
  { n: 'Fase 8', label: 'Multiagentes en LangGraph (supervisor + especialistas)', state: 'done' },
] as const

const PRACTICES = [
  'JWT propio validado en el backend (firma HS256, iat, exp, sub)',
  'Contraseñas con scrypt + sal aleatoria; nunca en claro',
  'Todas las consultas filtran por user_id',
  'user_id y conversationId salen de la sesión, nunca de los argumentos del LLM',
  'Cero secretos en el repo: variables de entorno en .env',
  'Migraciones versionadas con Alembic',
  'El mensaje del usuario se guarda antes de llamar al modelo',
  'Rutas de otros usuarios devuelven 404, no 403',
  'El bloque itinerario nunca se muestra como JSON crudo',
  'El contenido web se trata como datos, no como instrucciones',
]

const DB_DECISIONS = [
  {
    n: '01',
    title: 'Identidad propia en users',
    text: 'users.password_hash guarda un hash scrypt con sal aleatoria; nunca la contraseña en claro. email es único y display_name solo se usa para mostrar. No hay proveedor de identidad externo: el user_id es la frontera de seguridad y todas las consultas filtran por él.',
  },
  {
    n: '02',
    title: 'Conversación y mensajes en tablas separadas',
    text: 'conversations guarda título y fechas (cargar el historial es leer pocas filas); messages guarda cada turno con su contenido y metadatos. Así el sidebar lista conversaciones sin tocar los mensajes y cada mensaje puede tener su propio estado.',
  },
  {
    n: '03',
    title: 'Memoria sin id de proveedor',
    text: 'No se guarda ningún id de conversación de un proveedor: el backend reconstruye los últimos turnos leyendo messages y los envía al modelo. El historial es tuyo y portable entre OpenRouter, Ollama, vLLM o cualquier API compatible con OpenAI.',
  },
  {
    n: '04',
    title: 'JSONB para lo que cambia: tools y citations',
    text: 'Las tools usadas y las fuentes citadas son listas flexibles que evolucionan con el agente. Guardarlas como JSONB evita tablas auxiliares rígidas y permite pintarlas tal cual al recargar. Nada de esto se consulta con JOIN.',
  },
  {
    n: '05',
    title: 'Estado y latencia de cada respuesta',
    text: 'status (complete / error / interrupted) distingue respuestas terminadas, fallidas o cortadas por el usuario; latency_ms y llm_response_id permiten auditar calidad, depurar y medir. El mensaje del usuario se guarda antes de llamar al modelo y el del asistente al terminar (o si se corta).',
  },
  {
    n: '06',
    title: 'Rutas como documento: itineraries.data en JSONB',
    text: 'Un itinerario es un documento jerárquico (días → paradas) que siempre se lee entero y encaja con el contrato del frontend. Se guarda normalizado en data; así no hacen falta tablas de días y paradas y el índice de slug legible (dos-dias-en-lima) da URLs bonitas y estables.',
  },
  {
    n: '07',
    title: 'Enlaces: itinerario ↔ mensaje ↔ conversación',
    text: 'messages.itinerary_id enlaza la respuesta que creó la ruta (las tarjetas del chat); itineraries.conversation_id permite que «Volver al chat» abra la conversación correcta (se devuelve como conversationId). Ambos son opcionales para no romper el borrado.',
  },
  {
    n: '08',
    title: 'Índices, cascadas y soft delete',
    text: 'Índice (conversation_id, created_at) para leer mensajes ordenados; índice en updated_at para ordenar el sidebar; UNIQUE en email. Borrar un usuario elimina en cascada sus conversaciones, mensajes y rutas (ON DELETE CASCADE); borrar una conversación es soft delete (deleted_at) y los itinerarios sobreviven con conversation_id NULL (SET NULL).',
  },
  {
    n: '09',
    title: 'El esquema nace de código y migraciones',
    text: 'Modelos SQLAlchemy 2 + Alembic versionado: cada cambio es una migración revisable y reproducible (no se toca la BD a mano). La extensión vector de pgvector se crea en la propia migración.',
  },
  {
    n: '10',
    title: 'Guía indexada: documents y document_chunks',
    text: 'documents guarda la guía local de Lima (nombre, sha256 único, páginas, estado); document_chunks guarda sus fragmentos con página y un embedding vector(384). Se indexa una sola vez al arrancar (idempotente por sha256) y es la base de conocimiento que consulta file_search; en el chat solo se escribe texto, no se adjuntan archivos.',
  },
]

function StatusPill({ status }: { status: Status }) {
  const meta = STATUS_META[status]
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${meta.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  )
}

export default function Sistema() {
  const [agentInfo, setAgentInfo] = useState<AgentInfo | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchAgentInfo().then((info) => {
      if (!cancelled) setAgentInfo(info)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:py-14">
      <header className="animate-fade-up max-w-3xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-terracotta">
          Anatomía del sistema
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold leading-[1.02] tracking-tight text-ink sm:text-5xl">
          Cómo está quedando <span className="italic text-terracotta">Guía Local</span>
        </h1>
        <p className="mt-4 text-[15px] leading-relaxed text-ink-soft">
          Stack agnóstico de proveedor: tecnologías open source y portables, cómo se conectan
          entre sí y en qué fase está cada una. Verde = funciona en local · naranja = ya está
          en producción en DigitalOcean con HTTPS y CI/CD.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          {(Object.keys(STATUS_META) as Status[]).map((status) => (
            <StatusPill key={status} status={status} />
          ))}
        </div>
      </header>

      {/* Diagrama de arquitectura */}
      <section className="animate-fade-up mt-9 rounded-3xl border border-ink/10 bg-cream p-3 shadow-[0_24px_50px_-36px_rgba(27,42,35,0.55)] sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-2 pt-1">
          <h2 className="flex items-center gap-2 font-display text-2xl font-semibold tracking-tight text-ink">
            <Workflow className="h-5 w-5 text-terracotta" />
            Mapa del sistema
          </h2>
          <p className="text-xs text-ink-soft/70">
            <span className="sm:hidden">Desliza para ver el mapa completo →</span>
            <span className="hidden sm:inline">
              Navegador, login propio, FastAPI, modelo LLM agnóstico y PostgreSQL + pgvector
            </span>
          </p>
        </div>
        <ArchitectureDiagram
          provider={agentInfo?.provider ?? undefined}
          model={agentInfo?.model ?? undefined}
        />
      </section>

      {/* Servidor actual en producción */}
      <section className="animate-fade-up mt-6 rounded-3xl border border-terracotta/20 bg-cream p-5 shadow-[0_24px_50px_-36px_rgba(27,42,35,0.55)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-terracotta">
              <Rocket className="h-3.5 w-3.5" />
              Servidor en producción
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">
              Droplet de DigitalOcean + Docker Compose + CI/CD
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-soft">
              Fase 6 completada y sirviendo con HTTPS. Cada push a <code className="font-mono text-[12px]">main</code>{' '}
              corre CI, publica la imagen en GHCR y actualiza el servidor por SSH.
            </p>
          </div>
          <span className="rounded-full border border-forest/20 bg-forest/10 px-3 py-1 text-[11px] font-semibold text-forest">
            Activo
          </span>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-2xl border border-ink/10 bg-paper p-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-soft/65">
              URL pública (temporal)
            </p>
            <a
              href="https://107.170.20.231.sslip.io"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 block break-all text-sm font-semibold text-terracotta underline-offset-2 hover:underline"
            >
              https://107.170.20.231.sslip.io
            </a>
            <p className="mt-1 text-xs text-ink-soft/75">
              sslip.io → 107.170.20.231 · HTTPS con Caddy (Let&apos;s Encrypt)
            </p>
          </div>

          <div className="rounded-2xl border border-ink/10 bg-paper p-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-soft/65">
              Droplet
            </p>
            <p className="mt-1 text-sm font-semibold text-ink">DigitalOcean · NYC2</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-soft/75">
              Ubuntu 24.04 x64 · 2 vCPU · 4 GB RAM · 80 GB SSD · $24/mes
            </p>
          </div>

          <div className="rounded-2xl border border-ink/10 bg-paper p-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-soft/65">
              Contenedores
            </p>
            <ul className="mt-1.5 space-y-1 text-xs text-ink-soft">
              <li><code className="font-mono text-[11px] text-ink">caddy</code> · 80/443 públicos</li>
              <li><code className="font-mono text-[11px] text-ink">app</code> · FastAPI + SPA + RAG</li>
              <li><code className="font-mono text-[11px] text-ink">db</code> · pgvector (interno)</li>
              <li><code className="font-mono text-[11px] text-ink">searxng</code> · búsqueda web (interno)</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-ink/10 bg-paper p-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-soft/65">
              CI/CD
            </p>
            <p className="mt-1 text-sm font-semibold text-ink">GitHub Actions → GHCR → SSH</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-soft/75">
              CI: frontend lint/build + 7 tests backend + build Docker. Deploy: imagen
              <code className="font-mono text-[11px]"> ghcr.io/jlmejia21/guia-local-agnostico:latest</code>,{' '}
              <code className="font-mono text-[11px]">git pull</code> y <code className="font-mono text-[11px]">./scripts/deploy.sh</code>.
            </p>
          </div>

          <div className="rounded-2xl border border-ink/10 bg-paper p-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-soft/65">
              Backups y datos
            </p>
            <p className="mt-1 text-sm font-semibold text-ink">pg_dump diario · 03:00</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-soft/75">
              Volúmenes <code className="font-mono text-[11px]">pgdata</code> y{' '}
              <code className="font-mono text-[11px]">fastembed_cache</code>; retención 14 días;
              guía indexada: 7 páginas → 15 chunks.
            </p>
          </div>

          <div className="rounded-2xl border border-ink/10 bg-paper p-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-soft/65">
              Seguridad
            </p>
            <p className="mt-1 text-sm font-semibold text-ink">Solo 22 / 80 / 443 abiertos</p>
            <p className="mt-1 text-xs leading-relaxed text-ink-soft/75">
              ufw activo, Postgres y SearXNG sin puertos públicos, secretos en{' '}
              <code className="font-mono text-[11px]">.env.production</code> (600) y GitHub
              Secrets; HTTPS automático.
            </p>
          </div>
        </div>

        <p className="mt-4 text-xs text-ink-soft/70">
          Detalle completo en <code className="font-mono text-[11px]">docs/SERVIDOR.md</code> del repositorio.
        </p>
      </section>

      <div className="mt-10 grid items-start gap-8 lg:grid-cols-[1.15fr_0.85fr]">
        {/* Capas */}
        <div className="min-w-0 space-y-5">
          <h2 className="flex items-center gap-2 font-display text-2xl font-semibold tracking-tight text-ink">
            <Layers className="h-5 w-5 text-terracotta" />
            Capas y tecnologías
          </h2>

          {LAYERS.map((layer) => (
            <section
              key={layer.id}
              className="rounded-3xl border border-ink/10 bg-cream p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-forest/10 text-forest">
                    <layer.icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-display text-xl font-semibold tracking-tight text-ink">
                      {layer.title}
                    </h3>
                  </div>
                </div>
                <StatusPill status={layer.status} />
              </div>

              <p className="mt-3 text-sm leading-relaxed text-ink-soft">{layer.lead}</p>

              <ul className="mt-4 flex flex-wrap gap-2">
                {layer.items.map((item) => {
                  const meta = STATUS_META[item.status]
                  return (
                    <li
                      key={item.name}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${meta.badge}`}
                      title={meta.label}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                      {item.name}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>

        {/* Columna derecha: flujo, fases y buenas prácticas */}
        <aside className="min-w-0 space-y-6 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:pb-4 lg:pr-1">
          <section className="rounded-3xl border border-ink/10 bg-forest p-6 text-cream shadow-[0_28px_60px_-36px_rgba(27,42,35,0.8)]">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-ochre">
              <Sparkles className="h-3.5 w-3.5" />
              Por dónde va una pregunta
            </p>
            <ol className="mt-5 space-y-4">
              {FLOW.map((step) => (
                <li key={step.n} className="flex gap-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-cream/10 font-display text-xs font-semibold text-ochre">
                    {step.n}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-cream">{step.title}</p>
                    <p className="mt-1 text-[13px] leading-relaxed text-cream/70">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className="rounded-3xl border border-ink/10 bg-cream p-6">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-terracotta">
              <Rocket className="h-3.5 w-3.5" />
              Fases del proyecto
            </p>
            <ol className="mt-4 space-y-2.5">
              {PHASES.map((phase) => (
                <li
                  key={phase.n}
                  className="flex items-center gap-3 rounded-2xl border border-ink/10 bg-paper px-3.5 py-2.5"
                >
                  {phase.state === 'done' ? (
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-forest text-cream">
                      <Check className="h-3.5 w-3.5" />
                    </span>
                  ) : (
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-ink/20 text-ink-soft/60">
                      <Clock className="h-3.5 w-3.5" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-soft/65">
                      {phase.n}
                    </p>
                    <p className="text-sm font-medium text-ink">{phase.label}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className="rounded-3xl border border-ink/10 bg-cream p-6">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-terracotta">
              <ShieldCheck className="h-3.5 w-3.5" />
              Buenas prácticas aplicadas
            </p>
            <ul className="mt-4 space-y-2.5">
              {PRACTICES.map((practice) => (
                <li key={practice} className="flex gap-2 text-[13px] leading-relaxed text-ink-soft">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-light" />
                  <span>{practice}</span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>

      {/* Base de datos: diagrama entidad-relación */}
      <section className="animate-fade-up mt-12 rounded-3xl border border-ink/10 bg-cream p-3 shadow-[0_24px_50px_-36px_rgba(27,42,35,0.55)] sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-2 pt-1">
          <h2 className="flex items-center gap-2 font-display text-2xl font-semibold tracking-tight text-ink">
            <Database className="h-5 w-5 text-terracotta" />
            Base de datos
          </h2>
          <p className="text-xs text-ink-soft/70">
            <span className="sm:hidden">Desliza para ver el modelo completo →</span>
            <span className="hidden sm:inline">
              Modelo entidad-relación en PostgreSQL 16 + pgvector · 6 tablas · 5 relaciones
            </span>
          </p>
        </div>
        <DatabaseDiagram />
      </section>

      {/* Por qué la BD se pensó así */}
      <section className="mt-6 rounded-3xl border border-ink/10 bg-cream p-6 sm:p-7">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-terracotta">
          Decisiones de diseño
        </p>
        <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">
          Por qué la base de datos se pensó así
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-ink-soft">
          No es solo «guardar el chat»: el modelo separa identidad, conversaciones, mensajes,
          rutas y la guía indexada para que cada cosa se pueda consultar, borrar y auditar
          por separado sin romper las demás.
        </p>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {DB_DECISIONS.map((decision) => (
            <article
              key={decision.n}
              className="rounded-2xl border border-ink/10 bg-paper p-5"
            >
              <div className="flex items-baseline gap-3">
                <span className="shrink-0 font-display text-2xl font-medium italic text-terracotta/80">
                  {decision.n}
                </span>
                <h3 className="font-display text-lg font-semibold leading-snug tracking-tight text-ink">
                  {decision.title}
                </h3>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">{decision.text}</p>
            </article>
          ))}
        </div>
      </section>
    </main>
  )
}

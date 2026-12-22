import {
  BookOpen,
  Bot,
  Check,
  Copy,
  FileText,
  Globe,
  Info,
  Server,
  ShieldCheck,
  Sparkles,
  User,
  Workflow,
} from 'lucide-react'
import { useEffect, useState, type ComponentType } from 'react'
import MultiAgentDiagram from '../components/MultiAgentDiagram'
import { fetchAgentInfo } from '../services/api'
import type { AgentInfo } from '../types'

const TOOL_META: Record<
  string,
  { label: string; icon: ComponentType<{ className?: string }>; description: string }
> = {
  web_search: {
    label: 'Web search',
    icon: Globe,
    description:
      'Busca en la web datos que cambian (clima, eventos, horarios) usando SearXNG self-hosted.',
  },
  file_search: {
    label: 'File search',
    icon: BookOpen,
    description:
      'Consulta la guía local de Lima (PDF base de conocimiento) antes de recomendar lugares, precios u horarios.',
  },
}

const PIPELINE: {
  n: string
  icon: ComponentType<{ className?: string }>
  title: string
  text: string
}[] = [
  {
    n: '01',
    icon: User,
    title: 'Tú preguntas en el chat',
    text: 'Cada conversación se guarda en PostgreSQL con tu usuario. La web manda tu mensaje al backend indicando qué conversación es.',
  },
  {
    n: '02',
    icon: Server,
    title: 'El backend habla con el modelo',
    text: 'FastAPI ejecuta el loop del agente y llama en streaming a cualquier API compatible con OpenAI (OpenRouter, Ollama, vLLM…) sin exponer claves en el navegador.',
  },
  {
    n: '03',
    icon: Sparkles,
    title: 'El supervisor elige al especialista',
    text: 'Un supervisor clasifica la intención (guía local, actualidad, mixto o ruta) y deriva al agente con las tools adecuadas. Los chips del chat muestran el agente y las tools que usó.',
  },
  {
    n: '04',
    icon: Bot,
    title: 'Si pides una ruta, añade un JSON',
    text: 'El agente incrusta un bloque itinerario. El backend lo extrae, lo normaliza y lo guarda con un id propio.',
  },
  {
    n: '05',
    icon: FileText,
    title: 'La web lo convierte en tarjeta y mapa',
    text: 'Sin JSON crudo en el chat: ves la ruta con días, paradas, tiempos, consejos y coordenadas en el mapa.',
  },
]

function toolName(type: string): string {
  return TOOL_META[type]?.label ?? type
}

const AGENT_NAMES: Record<string, string> = {
  supervisor: 'Supervisor',
  guia_agent: 'Guía local',
  actualidad_agent: 'Actualidad',
  mixto_agent: 'Mixto',
  rutas_investigador: 'Rutas · investigador',
  rutas_redactor: 'Rutas · redactor',
  alcance_agent: 'Alcance (fuera de Lima)',
  seguridad_agent: 'Seguridad (anti-manipulación)',
}

export default function Agent() {
  const [info, setInfo] = useState<AgentInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [copied, setCopied] = useState(false)
  const [selectedAgent, setSelectedAgent] = useState('supervisor')

  const agentList = info?.agents ?? []
  const selected = agentList.find((a) => a.name === selectedAgent) ?? agentList[0]
  // Si el backend ya devuelve el equipo, usamos SOLO el prompt del subagente elegido
  // (nunca el del supervisor como respaldo, para no mostrar un texto equivocado).
  const activePrompt = selected ? (selected.prompt ?? '') : (info?.instructions ?? '')

  useEffect(() => {
    let cancelled = false
    void fetchAgentInfo().then((data) => {
      if (cancelled) return
      setInfo(data)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!copied) return
    const t = window.setTimeout(() => setCopied(false), 2000)
    return () => window.clearTimeout(t)
  }, [copied])

  async function copyInstructions() {
    if (!activePrompt) return
    try {
      await navigator.clipboard.writeText(activePrompt)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:py-14">
      <header className="animate-fade-up max-w-3xl">
        <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-terracotta">
          Bajo el capó
        </p>
        <h1 className="mt-2 font-display text-4xl font-semibold leading-[1.02] tracking-tight text-ink sm:text-5xl">
          El agente detrás de <span className="italic text-terracotta">Guía Local</span>
        </h1>
        <p className="mt-4 text-[15px] leading-relaxed text-ink-soft">
          Guía Local es un asistente de viaje para Lima: preguntas en un chat y te responde como
          un amigo que vive ahí, con rutas, tiempos en soles y un mapa. Aquí tienes qué hace el
          proyecto y cómo está configurado el agente en el backend.
        </p>
      </header>

      <div className="mt-10 grid items-start gap-8 lg:grid-cols-[1.15fr_0.85fr]">
        {/* Columna izquierda */}
        <div className="min-w-0 space-y-8">
          <section className="rounded-3xl border border-ink/10 bg-cream p-6 sm:p-7">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-terracotta">
              <Sparkles className="h-3.5 w-3.5" />
              Qué hace el proyecto
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">
              Un chat para armar tu plan en Lima
            </h2>
            <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-ink-soft">
              <p>
                Le cuentas cuántos días tienes y qué te provoca hacer. El agente consulta una{' '}
                <strong className="font-semibold text-ink">guía local de Lima</strong> (barrios,
                paradas, tiempos, presupuesto y consejos) y, cuando hace falta, busca en la web el
                clima o los eventos de estos días.
              </p>
              <p>
                Para preguntas simples responde en texto. Cuando pides una ruta, añade un bloque
                con el itinerario en JSON que el backend valida y convierte en una tarjeta; al
                abrirla ves cada día, sus paradas y el mapa de Lima.
              </p>
            </div>
          </section>

          <section className="rounded-3xl border border-ink/10 bg-cream p-6 sm:p-7">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-terracotta">
              <Server className="h-3.5 w-3.5" />
              Cómo funciona
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">
              Del mensaje al mapa, paso a paso
            </h2>
            <ol className="mt-5 space-y-4">
              {PIPELINE.map((step) => (
                <li key={step.n} className="flex gap-3.5">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink/5 text-ink">
                    <step.icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">
                      <span className="mr-2 font-display italic text-terracotta">{step.n}</span>
                      {step.title}
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-ink-soft">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        {/* Columna derecha: ficha del agente */}
        <aside className="min-w-0 lg:sticky lg:top-24">
          <section className="overflow-hidden rounded-3xl border border-ink/10 bg-forest text-cream shadow-[0_28px_60px_-36px_rgba(27,42,35,0.8)]">
            <div className="flex items-center justify-between gap-3 border-b border-cream/10 px-6 py-4">
              <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-ochre">
                <Bot className="h-3.5 w-3.5" />
                Ficha del agente
              </p>
              {info && (
                <span className="rounded-full border border-cream/20 px-2.5 py-0.5 text-[11px] text-cream/80">
                  versión {info.version}
                </span>
              )}
            </div>

            {loading ? (
              <div className="flex items-center gap-3 px-6 py-8 text-sm text-cream/75">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-cream/20 border-t-ochre" />
                Leyendo la ficha del agente…
              </div>
            ) : !info ? (
              <div className="px-6 py-6">
                <div className="flex gap-2.5 rounded-2xl border border-ochre/40 bg-ochre/10 p-4 text-sm leading-relaxed text-cream/85">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-ochre" />
                  <p>
                    No pude leer la ficha del agente (el backend no está disponible). Con el
                    backend activo aquí verás el modelo, las tools y las instrucciones reales
                    del agente.
                  </p>
                </div>
              </div>
            ) : (
              <>
                <dl className="space-y-4 px-6 py-6">
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-xs uppercase tracking-[0.16em] text-cream/55">Nombre</dt>
                    <dd className="font-display text-lg font-medium">{info.name}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-xs uppercase tracking-[0.16em] text-cream/55">Tipo</dt>
                    <dd className="text-sm">
                      {info.kind === 'langgraph-multiagent'
                        ? 'Multiagente (supervisor + especialistas)'
                        : info.kind === 'tool_agent'
                          ? 'Agente con tools (loop propio)'
                          : info.kind}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-xs uppercase tracking-[0.16em] text-cream/55">Modelo</dt>
                    <dd className="rounded-full bg-ochre px-3 py-1 font-mono text-xs font-semibold text-ink">
                      {info.model}
                    </dd>
                  </div>
                  {info.provider && (
                    <div className="flex items-baseline justify-between gap-4">
                      <dt className="text-xs uppercase tracking-[0.16em] text-cream/55">
                        Proveedor
                      </dt>
                      <dd className="text-sm">{info.provider}</dd>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between gap-4">
                    <dt className="text-xs uppercase tracking-[0.16em] text-cream/55">Estado</dt>
                    <dd className="inline-flex items-center gap-1.5 text-sm">
                      <span className="h-1.5 w-1.5 rounded-full bg-ochre" />
                      Conectado y verificado
                    </dd>
                  </div>

                  <div>
                    <dt className="text-xs uppercase tracking-[0.16em] text-cream/55">Tools</dt>
                    <dd className="mt-2.5 space-y-2.5">
                      {info.tools.length === 0 && (
                        <p className="text-sm text-cream/70">Sin tools configuradas.</p>
                      )}
                      {info.tools.map((tool) => {
                        const meta = TOOL_META[tool.type]
                        const Icon = meta?.icon ?? Sparkles
                        return (
                          <div
                            key={tool.type}
                            className="rounded-2xl border border-cream/10 bg-cream/[0.06] p-3.5"
                          >
                            <p className="flex items-center gap-2 text-sm font-semibold text-cream">
                              <Icon className="h-4 w-4 text-ochre" />
                              {toolName(tool.type)}
                              {meta && (
                                <span className="font-normal text-cream/50">· {tool.type}</span>
                              )}
                            </p>
                            {meta && (
                              <p className="mt-1 text-[13px] leading-relaxed text-cream/70">
                                {meta.description}
                              </p>
                            )}
                            {tool.files && tool.files.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {tool.files.map((file) => (
                                  <span
                                    key={file.id}
                                    className="inline-flex items-center gap-1.5 rounded-full border border-cream/15 px-2.5 py-1 text-[11px] text-cream/85"
                                  >
                                    <FileText className="h-3 w-3 text-ochre" />
                                    {file.filename ?? file.id}
                                    {file.status && (
                                      <span className="text-cream/50">· {file.status}</span>
                                    )}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </dd>
                  </div>

                  {info.agents && info.agents.length > 0 && (
                    <div>
                      <dt className="text-xs uppercase tracking-[0.16em] text-cream/55">
                        Equipo de agentes
                      </dt>
                      <dd className="mt-2 space-y-1.5">
                        {info.agents.map((agentItem) => (
                          <div
                            key={agentItem.name}
                            className="rounded-xl border border-cream/10 bg-cream/[0.06] px-3 py-2"
                          >
                            <p className="font-mono text-[11px] font-semibold text-ochre">
                              {agentItem.name}
                            </p>
                            <p className="text-[12px] leading-relaxed text-cream/70">
                              {agentItem.role}
                            </p>
                          </div>
                        ))}
                      </dd>
                    </div>
                  )}

                  {(info.modelBaseUrl || info.projectEndpoint) && (
                    <div>
                      <dt className="text-xs uppercase tracking-[0.16em] text-cream/55">
                        Endpoint del modelo
                      </dt>
                      <dd className="mt-1 break-all font-mono text-[11px] leading-relaxed text-cream/70">
                        {(info.modelBaseUrl || info.projectEndpoint || '').replace(/^https:\/\//, '')}
                      </dd>
                    </div>
                  )}
                </dl>
              </>
            )}
          </section>
        </aside>
      </div>

      {/* Grafo del equipo multiagente */}
      <section className="mt-8 rounded-3xl border border-ink/10 bg-cream p-3 shadow-[0_24px_50px_-36px_rgba(27,42,35,0.55)] sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-2 pt-1">
          <h2 className="flex items-center gap-2 font-display text-2xl font-semibold tracking-tight text-ink">
            <Workflow className="h-5 w-5 text-terracotta" />
            Grafo del equipo
          </h2>
          <p className="text-xs text-ink-soft/70">
            <span className="sm:hidden">Desliza para ver el grafo completo →</span>
            <span className="hidden sm:inline">
              Supervisor → Guía local · Actualidad · Mixto · Rutas (investigador → redactor)
            </span>
          </p>
        </div>
        <MultiAgentDiagram agents={info?.agents} />
      </section>

      {/* Guardrails activos */}
      {info?.guardrails && (
        <section className="mt-8 rounded-3xl border border-ink/10 bg-cream p-6 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-terracotta">
                <ShieldCheck className="h-3.5 w-3.5" />
                Guardrails activos
              </p>
              <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">
                Qué protege al agente (antes, durante y después del modelo)
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-ink-soft">
                Límites y filtros deterministas configurados en el backend. Se aplican a todos los
                especialistas y no dependen de que el modelo obedezca.
              </p>
            </div>
            <span className="rounded-full border border-forest/20 bg-forest/10 px-3 py-1 text-[11px] font-semibold text-forest">
              Fase 1
            </span>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-2xl border border-ink/10 bg-paper p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-soft/65">
                Máx. tokens de salida por agente
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {Object.entries(info.guardrails.node_max_tokens).map(([node, value]) => (
                  <span
                    key={node}
                    className="inline-flex items-center gap-1 rounded-full border border-ink/10 bg-cream px-2.5 py-1 text-[11px] text-ink-soft"
                  >
                    <span className="font-medium text-ink">{AGENT_NAMES[node] ?? node}</span>
                    <code className="font-mono text-[10.5px] font-semibold text-terracotta-deep">{value}</code>
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-ink/10 bg-paper p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-soft/65">
                Presupuesto de tools por turno
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {Object.entries(info.guardrails.tool_budgets).map(([node, value]) => (
                  <span
                    key={node}
                    className="inline-flex items-center gap-1 rounded-full border border-ink/10 bg-cream px-2.5 py-1 text-[11px] text-ink-soft"
                  >
                    <span className="font-medium text-ink">{AGENT_NAMES[node] ?? node}</span>
                    <code className="font-mono text-[10.5px] font-semibold text-terracotta-deep">×{value}</code>
                  </span>
                ))}
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-ink-soft/70">
                Se conserva 1 llamada por tool y respuesta; al agotar presupuesto se fuerza la
                respuesta final.
              </p>
            </div>

            <div className="rounded-2xl border border-ink/10 bg-paper p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-soft/65">
                Contexto y salida
              </p>
              <ul className="mt-2 space-y-1 text-xs text-ink-soft">
                <li>Historial: <strong className="text-ink">{info.guardrails.max_history_chars.toLocaleString('es-PE')}</strong> caracteres máx.</li>
                <li>Salida visible: <strong className="text-ink">{info.guardrails.max_output_chars.toLocaleString('es-PE')}</strong> caracteres máx.</li>
                <li>Resultado de tool: <strong className="text-ink">{info.guardrails.max_tool_result_chars.toLocaleString('es-PE')}</strong> caracteres máx.</li>
                <li>Sanitizador de stream: quita DSML / tokens especiales.</li>
              </ul>
            </div>

            <div className="rounded-2xl border border-ink/10 bg-paper p-4">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-soft/65">
                Rate limiting ({info.guardrails.rate_limit_backend ?? 'memory'})
              </p>
              <p className="mt-2 text-sm font-semibold text-ink">
                Chat: {info.guardrails.rate_limit_chat_per_minute} mensajes/min por usuario
              </p>
              <p className="text-sm font-semibold text-ink">
                Auth: {info.guardrails.rate_limit_auth_per_minute} intentos/min por IP
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-soft/75">
                Al superar el límite: <code className="font-mono text-[11px]">429</code> +
                cabecera <code className="font-mono text-[11px]">Retry-After</code>. Backend{' '}
                <code className="font-mono text-[11px]">memory</code> (por proceso) o{' '}
                <code className="font-mono text-[11px]">postgres</code> (persistente y compartido
                entre réplicas).
              </p>
            </div>

            <div className="rounded-2xl border border-ink/10 bg-paper p-4 sm:col-span-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-ink-soft/65">
                Checks deterministas
              </p>
              <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {info.guardrails.checks.map((check) => (
                  <li key={check} className="flex gap-1.5 text-[12px] leading-relaxed text-ink-soft">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-light" />
                    <span>{check}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <p className="mt-4 text-xs text-ink-soft/70">
            Configurable en <code className="font-mono text-[11px]">backend/.env</code> (
            <code className="font-mono text-[11px]">MAX_TOKENS_*</code>,{' '}
            <code className="font-mono text-[11px]">RATE_LIMIT_*</code>,{' '}
            <code className="font-mono text-[11px]">MAX_*_CHARS</code>). Tests en{' '}
            <code className="font-mono text-[11px]">backend/tests/test_guardrails.py</code>.
          </p>
        </section>
      )}

      {/* Instrucciones completas */}
      <section className="mt-8 rounded-3xl border border-ink/10 bg-cream p-6 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-terracotta">
              <Sparkles className="h-3.5 w-3.5" />
              Prompts de los agentes
            </p>
            <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">
              Cada especialista tiene su propio prompt
            </h2>
            <p className="mt-1 text-sm text-ink-soft">
              Elige un agente del equipo para ver las instrucciones exactas con las que responde
              (supervisor, guía local, actualidad, mixto, investigador o redactor de rutas).
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {agentList.length > 0 && (
              <label className="flex items-center gap-2 text-xs font-medium text-ink-soft">
                <span className="sr-only sm:not-sr-only">Agente</span>
                <select
                  value={selected?.name ?? selectedAgent}
                  onChange={(e) => setSelectedAgent(e.target.value)}
                  aria-label="Elegir agente para ver su prompt"
                  className="rounded-xl border border-ink/15 bg-paper px-3 py-2 text-sm font-medium text-ink outline-none transition-colors focus:border-terracotta/60"
                >
                  {agentList.map((agentItem) => (
                    <option key={agentItem.name} value={agentItem.name}>
                      {AGENT_NAMES[agentItem.name] ?? agentItem.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {activePrompt && (
              <button
                type="button"
                onClick={() => void copyInstructions()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-ink/15 bg-paper px-3.5 py-2 text-xs font-medium text-ink-soft transition-colors hover:border-terracotta/50 hover:text-terracotta"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-forest-light" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copiar prompt
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {selected && (
          <p className="mt-4 flex flex-wrap items-center gap-2 text-xs text-ink-soft">
            <span className="rounded-full border border-forest/20 bg-forest/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-forest">
              {selected.name}
            </span>
            <span>{selected.role}</span>
          </p>
        )}

        {activePrompt ? (
          <pre className="mt-4 max-h-[520px] overflow-auto whitespace-pre-wrap rounded-2xl border border-ink/10 bg-paper p-5 font-mono text-[12.5px] leading-relaxed text-ink-soft">
            {activePrompt}
          </pre>
        ) : (
          <div className="mt-5 flex gap-2.5 rounded-2xl border border-ochre/40 bg-ochre/10 p-4 text-sm leading-relaxed text-ink-soft">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-terracotta" />
            <p>
              {loading
                ? 'Cargando los prompts del equipo…'
                : 'Los prompts no están disponibles sin conexión al backend. Con el backend activo se muestran aquí, leídos de la configuración del agente.'}
            </p>
          </div>
        )}
      </section>
    </main>
  )
}

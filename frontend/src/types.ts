export type Role = 'user' | 'assistant'

export interface ToolActivity {
  id: string
  /** Nombre real del tool: 'web_search' | 'file_search' | ... */
  tool?: string
  label: string
  status: 'running' | 'done'
}

export interface Citation {
  type?: string
  url?: string
  title?: string
  file_id?: string
  filename?: string
  index?: number
}

export interface Message {
  id: string
  role: Role
  content: string
  tools?: ToolActivity[]
  citations?: Citation[]
  itineraryId?: string
  itineraryLoading?: boolean
  pending?: boolean
  /** Multiagente: código del especialista que respondió ('guia' | 'actualidad' | 'mixto' | 'ruta') */
  agent?: string
  /** Etiqueta legible del especialista (la envía el backend en el evento `agent`) */
  agentLabel?: string
}

export interface Conversation {
  id: string
  title: string
  messages: Message[]
  updatedAt: number
}

export type PlaceCategory = 'food' | 'market' | 'culture' | 'nature' | 'night' | 'walk'

export interface Place {
  id: string
  name: string
  category: PlaceCategory
  description: string
  tip?: string
  time?: string
  duration?: string
  cost?: string
  lat: number
  lng: number
}

export interface DayPlan {
  day: number
  title: string
  summary: string
  places: Place[]
}

export interface Itinerary {
  id: string
  title: string
  subtitle: string
  city: string
  region: string
  days: DayPlan[]
  tags: string[]
  budget: string
  intro: string
  /** Id de la conversación que originó la ruta (para "Volver al chat") */
  conversationId?: string | null
}

export interface Me {
  id: string
  email: string
  displayName: string
}

export interface ConversationSummary {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}

export interface AgentToolFile {
  id: string
  filename?: string | null
  status?: string | null
}

export interface AgentTool {
  type: string
  vectorStoreIds?: string[]
  files?: AgentToolFile[]
}

/** Ficha real del agente (GET /api/agent). */
export interface AgentInfo {
  name: string
  version: string
  kind: string | null
  model: string | null
  provider?: string
  modelBaseUrl?: string
  instructions: string
  tools: AgentTool[]
  agents?: { name: string; role: string; prompt?: string }[]
  guardrails?: {
    node_max_tokens: Record<string, number>
    tool_budgets: Record<string, number>
    max_output_chars: number
    max_tool_result_chars: number
    max_history_chars: number
    rate_limit_chat_per_minute: number
    rate_limit_auth_per_minute: number
    rate_limit_backend?: string
    metrics_backend?: string
    checks: string[]
  }
  description?: string
  createdAt?: string
  projectEndpoint?: string
}

/**
 * Eventos que emite el "stream" del asistente.
 * El mock los genera igual que lo hará el backend real:
 * actividad de herramientas (tools) + tokens de texto + adjuntos (itinerario).
 */
export type ChatEvent =
  | { type: 'agent'; agent: string; label: string }
  | { type: 'tool_start'; id: string; tool?: string; label: string }
  | { type: 'tool_done'; id: string }
  | { type: 'token'; value: string }
  | { type: 'citations'; items: Citation[] }
  | { type: 'itinerary_start' }
  | { type: 'itinerary'; id: string; itinerary?: Itinerary }
  | { type: 'error'; message: string }
  | { type: 'done' }

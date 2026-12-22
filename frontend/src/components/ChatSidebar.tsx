import { LogOut, Plus, Trash2, X } from 'lucide-react'
import type { ConversationSummary, Me } from '../types'

export type BackendMode = 'checking' | 'online' | 'mock' | 'offline'

function relativeTime(iso: string): string {
  const ts = new Date(iso).getTime()
  if (Number.isNaN(ts)) return ''
  const diffMin = Math.round((Date.now() - ts) / 60000)
  if (diffMin < 1) return 'ahora'
  if (diffMin < 60) return `hace ${diffMin} min`
  const hours = Math.round(diffMin / 60)
  if (hours < 24) return `hace ${hours} h`
  const days = Math.round(hours / 24)
  if (days < 7) return `hace ${days} d`
  return new Date(ts).toLocaleDateString('es-PE', { day: 'numeric', month: 'short' })
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase()
}

export default function ChatSidebar({
  mode,
  me,
  conversations,
  activeId,
  onNew,
  onSelect,
  onDelete,
  onClose,
  onLogout,
  opaque = false,
}: {
  mode: BackendMode
  me: Me | null
  conversations: ConversationSummary[] | null
  activeId: string | null
  onNew: () => void
  onSelect: (id: string) => void
  onDelete: (id: string) => void
  onClose?: () => void
  onLogout?: () => void
  /** Fondo opaco para el drawer móvil (encima del chat) */
  opaque?: boolean
}) {
  return (
    <div
      className={`flex h-full w-72 flex-col ${
        opaque ? 'bg-paper' : 'bg-paper-deep/35'
      }`}
    >
      <div className="flex items-center gap-2 p-4">
        <button
          type="button"
          onClick={onNew}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-ink/15 bg-cream px-3 py-2.5 text-sm font-medium text-ink transition-colors hover:border-terracotta/50 hover:text-terracotta"
        >
          <Plus className="h-4 w-4" />
          Nueva conversación
        </button>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-ink/15 text-ink-soft transition-colors hover:text-ink md:hidden"
            aria-label="Cerrar historial"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-4">
        <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-ink-soft/60">
          Historial
        </p>

        {mode === 'checking' || (mode === 'online' && conversations === null) ? (
          <div className="space-y-2 px-0.5" role="status" aria-label="Cargando historial">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="animate-pulse rounded-xl border border-ink/5 bg-cream/60 px-3 py-2.5"
                style={{ animationDelay: `${i * 120}ms` }}
              >
                <div
                  className="h-3.5 rounded-full bg-ink/[0.08]"
                  style={{ width: `${72 - i * 14}%` }}
                />
                <div className="mt-2 h-2.5 w-16 rounded-full bg-ink/[0.06]" />
              </div>
            ))}
          </div>
        ) : mode === 'offline' ? (
          <p className="px-2 py-2 text-xs leading-relaxed text-ink-soft/75">
            Sin conexión con el backend. El historial estará disponible cuando vuelva.
          </p>
        ) : conversations === null ? (
          <p className="px-2 py-2 text-xs leading-relaxed text-ink-soft/75">
            Modo demo activado: el chat responde con datos simulados y no guarda
            conversaciones.
          </p>
        ) : conversations.length === 0 ? (
          <p className="px-2 py-2 text-xs leading-relaxed text-ink-soft/75">
            Aún no tienes conversaciones. Empieza una nueva y aparecerá aquí.
          </p>
        ) : (
          <div className="space-y-1">
            {conversations.map((conv) => {
              const isActive = conv.id === activeId
              return (
                <div
                  key={conv.id}
                  className={`group flex items-center gap-1 rounded-xl border pr-1 transition-colors ${
                    isActive
                      ? 'border-ink/10 bg-cream shadow-sm'
                      : 'border-transparent hover:bg-cream/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(conv.id)}
                    className="min-w-0 flex-1 px-3 py-2.5 text-left"
                  >
                    <p className="truncate text-sm font-medium text-ink">{conv.title}</p>
                    <p className="mt-0.5 text-[11px] text-ink-soft/65">
                      {relativeTime(conv.updatedAt)}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(conv.id)}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink-soft/50 opacity-100 transition-all hover:bg-terracotta/10 hover:text-terracotta focus:opacity-100 md:opacity-0 md:group-hover:opacity-100"
                    aria-label={`Borrar conversación: ${conv.title}`}
                    title="Borrar conversación"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Usuario */}
      <div className="border-t border-ink/10 p-4">
        {me ? (
          <div className="flex items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-forest font-display text-sm font-semibold text-cream">
              {initials(me.displayName)}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-medium text-ink">{me.displayName}</p>
              <p className="truncate text-[11px] text-ink-soft/65">{me.email}</p>
            </div>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink-soft/60 transition-colors hover:bg-cream hover:text-terracotta"
                aria-label="Cerrar sesión"
                title="Cerrar sesión"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : (
          <p className="text-xs text-ink-soft/70">Sin sesión · modo demo</p>
        )}
      </div>
    </div>
  )
}

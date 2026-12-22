import {
  ArrowLeft,
  Check,
  Clock,
  Lightbulb,
  MapPin,
  Share2,
  Wallet,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import MapView from '../components/MapView'
import { CATEGORY_META } from '../data/mock'
import { fetchItinerary, getItinerary } from '../services/api'
import type { Itinerary } from '../types'

export default function Itinerary() {
  const { id } = useParams<{ id: string }>()
  // key={id} reinicia el estado interno al cambiar de ruta sin efectos extra.
  return <ItineraryView key={id ?? 'none'} id={id} />
}

function ItineraryView({ id }: { id: string | undefined }) {
  // Primero caché/mock (síncrono); si no está, se pide al backend.
  const [itinerary, setItinerary] = useState<Itinerary | undefined>(() =>
    getItinerary(id),
  )
  const [loading, setLoading] = useState(() => Boolean(id) && !getItinerary(id))

  const [dayIndex, setDayIndex] = useState(0)
  const [activePlaceId, setActivePlaceId] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const t = window.setTimeout(() => setCopied(false), 2200)
    return () => window.clearTimeout(t)
  }, [copied])

  // Rutas generadas por el agente: pueden no estar en caché tras recargar la página.
  useEffect(() => {
    if (itinerary || !id) return
    let cancelled = false
    void fetchItinerary(id).then((found) => {
      if (cancelled) return
      if (found) setItinerary(found)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [id, itinerary])

  const day = useMemo(() => itinerary?.days[dayIndex], [itinerary, dayIndex])

  if (loading) {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-24 text-center">
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-ink/15 border-t-terracotta" />
        <p className="mt-4 text-sm text-ink-soft">Buscando tu ruta…</p>
      </main>
    )
  }

  if (!itinerary || !day) {
    return (
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-24 text-center">
        <span className="grid h-14 w-14 place-items-center rounded-full bg-terracotta/12 text-terracotta">
          <MapPin className="h-6 w-6" />
        </span>
        <h1 className="mt-5 font-display text-3xl font-semibold tracking-tight">
          No encontramos esa ruta
        </h1>
        <p className="mt-2 text-ink-soft">
          Puede que el enlace esté mal o que la ruta ya no exista.
        </p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Link
            to="/"
            className="rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-cream transition-colors hover:bg-forest"
          >
            Volver al chat
          </Link>
        </div>
      </main>
    )
  }

  async function share() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 lg:py-12">
      <Link
        to={
          itinerary.conversationId
            ? `/chat?c=${encodeURIComponent(itinerary.conversationId)}`
            : '/chat'
        }
        className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-soft transition-colors hover:text-terracotta"
      >
        <ArrowLeft className="h-4 w-4" />
        Volver al chat
      </Link>

      {/* Cabecera de la ruta */}
      <header className="mt-6 animate-fade-up">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.24em] text-terracotta">
          <MapPin className="h-3.5 w-3.5" />
          {itinerary.city} · {itinerary.region}
        </p>
        <div className="mt-3 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <h1 className="font-display text-4xl font-semibold leading-[1.02] tracking-tight text-ink sm:text-5xl">
              {itinerary.title}
            </h1>
            <p className="mt-3 text-lg leading-relaxed text-ink-soft">{itinerary.subtitle}</p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void share()}
              className="inline-flex items-center gap-2 rounded-full border border-ink/15 bg-cream px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-terracotta/50 hover:text-terracotta"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-forest-light" />
                  Enlace copiado
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4" />
                  Compartir
                </>
              )}
            </button>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ochre/25 px-3 py-1.5 text-xs font-medium text-ink">
            <Wallet className="h-3.5 w-3.5" />
            {itinerary.budget}
          </span>
          {itinerary.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-ink/12 bg-cream px-3 py-1.5 text-xs font-medium text-ink-soft"
            >
              {tag}
            </span>
          ))}
        </div>

        <p className="mt-6 max-w-3xl text-[15px] leading-relaxed text-ink-soft">
          {itinerary.intro}
        </p>
      </header>

      {/* Pestañas de días */}
      <div className="mt-9 flex flex-wrap gap-2 border-b border-ink/10 pb-4">
        {itinerary.days.map((d, i) => (
          <button
            key={d.day}
            type="button"
            onClick={() => {
              setDayIndex(i)
              setActivePlaceId(null)
            }}
            className={`rounded-full px-4 py-2 text-sm font-medium transition-all ${
              i === dayIndex
                ? 'bg-ink text-cream shadow-[0_10px_20px_-14px_rgba(27,42,35,0.9)]'
                : 'border border-ink/12 bg-cream text-ink-soft hover:border-terracotta/50 hover:text-ink'
            }`}
          >
            Día {d.day}
            <span
              className={`ml-2 text-[11px] font-normal ${
                i === dayIndex ? 'text-cream/70' : 'text-ink-soft/60'
              }`}
            >
              {d.places.length} paradas
            </span>
          </button>
        ))}
      </div>

      {/* Contenido: paradas + mapa */}
      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="order-2 lg:order-1">
          <div className="mb-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-terracotta">
              Día {day.day}
            </p>
            <h2 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {day.title}
            </h2>
            <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{day.summary}</p>
          </div>

          <ol className="space-y-4">
            {day.places.map((place, index) => {
              const meta = CATEGORY_META[place.category]
              const isActive = place.id === activePlaceId
              return (
                <li key={place.id}>
                  <article
                    onMouseEnter={() => setActivePlaceId(place.id)}
                    onClick={() => setActivePlaceId(place.id)}
                    className={`animate-fade-up cursor-pointer rounded-2xl border p-5 transition-all duration-300 ${
                      isActive
                        ? 'border-terracotta/60 bg-cream shadow-[0_22px_45px_-28px_rgba(27,42,35,0.6)]'
                        : 'border-ink/10 bg-cream/70 hover:border-terracotta/35 hover:bg-cream'
                    }`}
                    style={{ animationDelay: `${index * 60}ms` }}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`grid h-8 w-8 shrink-0 place-items-center rounded-full font-display text-sm font-semibold text-cream transition-colors ${
                          isActive ? 'bg-terracotta' : 'bg-forest'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${meta.chip}`}
                          >
                            <span>{meta.emoji}</span>
                            {meta.label}
                          </span>
                          {place.time && (
                            <span className="font-display text-lg font-semibold text-ink">
                              {place.time}
                            </span>
                          )}
                        </div>
                        <h3 className="mt-2 font-display text-xl font-semibold leading-snug tracking-tight text-ink">
                          {place.name}
                        </h3>
                        <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">
                          {place.description}
                        </p>

                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-ink-soft/85">
                          {place.duration && (
                            <span className="inline-flex items-center gap-1.5">
                              <Clock className="h-3.5 w-3.5" />
                              {place.duration}
                            </span>
                          )}
                          {place.cost && (
                            <span className="inline-flex items-center gap-1.5">
                              <Wallet className="h-3.5 w-3.5" />
                              {place.cost}
                            </span>
                          )}
                        </div>

                        {place.tip && (
                          <div className="mt-3.5 flex gap-2 rounded-r-xl border-l-2 border-ochre bg-ochre/15 px-3 py-2.5 text-[13px] leading-relaxed text-ink-soft">
                            <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-terracotta" />
                            <p>
                              <span className="font-semibold text-ink">Consejo: </span>
                              {place.tip}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                </li>
              )
            })}
          </ol>
        </div>

        {/* Mapa */}
        <div className="order-1 lg:order-2 lg:sticky lg:top-24">
          <div className="overflow-hidden rounded-3xl border border-ink/10 bg-cream shadow-[0_28px_60px_-36px_rgba(27,42,35,0.7)]">
            <div className="h-[300px] sm:h-[380px] lg:h-[520px]">
              <MapView
                places={day.places}
                activePlaceId={activePlaceId}
                onSelect={setActivePlaceId}
              />
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-ink/10 px-4 py-3 text-xs text-ink-soft/80">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-terracotta" />
                Toca un punto o una parada para resaltarla
              </span>
              <span className="hidden sm:inline">OpenStreetMap</span>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}

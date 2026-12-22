import { ArrowRight, CalendarDays, MapPin, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Itinerary } from '../types'

export default function ItineraryCard({
  itinerary,
  onOpen,
}: {
  itinerary: Itinerary
  onOpen?: () => void
}) {
  const totalPlaces = itinerary.days.reduce((acc, d) => acc + d.places.length, 0)

  return (
    <div className="overflow-hidden rounded-2xl border border-ink/10 bg-cream shadow-[0_18px_40px_-26px_rgba(27,42,35,0.55)]">
      <div className="h-1.5 w-full bg-[linear-gradient(90deg,var(--color-terracotta)_0%,var(--color-ochre)_45%,var(--color-forest)_100%)]" />
      <div className="p-5">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-terracotta">
          <MapPin className="h-3 w-3" />
          Ruta propuesta · {itinerary.days.length} {itinerary.days.length === 1 ? 'día' : 'días'}
        </p>
        <h3 className="mt-2 font-display text-xl font-semibold leading-snug tracking-tight text-ink">
          {itinerary.title}
        </h3>
        <p className="mt-1 text-sm text-ink-soft">{itinerary.subtitle}</p>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {itinerary.tags.map((tag) => (
            <span
              key={tag}
              className="rounded-full border border-ink/10 bg-paper px-2.5 py-0.5 text-[11px] font-medium text-ink-soft"
            >
              {tag}
            </span>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-ink/15 pt-4">
          <div className="flex items-center gap-4 text-xs text-ink-soft">
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5" />
              {totalPlaces} paradas
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Wallet className="h-3.5 w-3.5" />
              {itinerary.budget}
            </span>
          </div>
          <Link
            to={`/rutas/${itinerary.id}`}
            onClick={onOpen}
            className="group inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-medium text-cream transition-colors hover:bg-forest"
          >
            Ver ruta
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </div>
    </div>
  )
}

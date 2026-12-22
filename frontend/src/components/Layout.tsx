import { Compass } from 'lucide-react'
import { Link, NavLink, Outlet } from 'react-router-dom'

const navItems = [
  { to: '/', label: 'Chat', end: true },
  { to: '/agente', label: 'Agente', end: false },
  { to: '/sistema', label: 'Sistema', end: false },
]

export default function Layout() {
  return (
    <div className="relative flex min-h-dvh flex-col">
      {/* Textura de papel */}
      <div
        aria-hidden
        className="paper-grain pointer-events-none fixed inset-0 z-50 opacity-[0.05] mix-blend-multiply"
      />

      <header className="sticky top-0 z-40 h-16 border-b border-ink/10 bg-paper/85 backdrop-blur-md">
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" className="group flex shrink-0 items-center gap-2 sm:gap-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-terracotta text-cream shadow-[0_6px_14px_-6px_rgba(196,83,42,0.9)] transition-transform duration-300 group-hover:-rotate-12 sm:h-9 sm:w-9">
              <Compass className="h-5 w-5" strokeWidth={2.2} />
            </span>
            <span className="leading-none">
              <span className="block whitespace-nowrap font-display text-base font-semibold tracking-tight min-[400px]:text-lg sm:text-xl">
                Guía Local
              </span>
              <span className="mt-0.5 hidden text-[10px] font-medium uppercase tracking-[0.22em] text-ink-soft/70 sm:block">
                Lima · edición piloto
              </span>
            </span>
          </Link>

          <nav className="flex items-center gap-0 sm:gap-2">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `relative whitespace-nowrap rounded-full px-2 py-1.5 text-xs font-medium transition-colors min-[400px]:px-2.5 min-[400px]:text-[13px] sm:px-4 sm:text-sm ${
                    isActive
                      ? 'text-terracotta'
                      : 'text-ink-soft hover:bg-cream hover:text-ink'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {item.label}
                    {isActive && (
                      <span className="absolute inset-x-2 -bottom-[1px] h-[2px] rounded-full bg-terracotta min-[400px]:inset-x-2.5 sm:inset-x-4" />
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <div className="flex flex-1 flex-col">
        <Outlet />
      </div>

      <footer className="border-t border-ink/10 bg-paper-deep/40">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-6 text-xs text-ink-soft/80 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            <span className="font-display text-sm font-semibold text-ink">Guía Local</span> ·
            Agente guia-local agnóstico de proveedor · historial en PostgreSQL · login propio
            con JWT
          </p>
          <p>El chat necesita el backend activo; si no responde, te lo avisa.</p>
        </div>
      </footer>
    </div>
  )
}

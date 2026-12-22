/**
 * Grafo del equipo multiagente de Guía Local (SVG propio, sin librerías).
 * Supervisor (DeepSeek) → guia / actualidad / mixto / rutas (investigador → redactor).
 */

import type { AgentInfo } from '../types'

const INK = '#1b2a23'
const SOFT = '#40534a'
const FOREST = '#1f4a3a'
const TERRACOTTA = '#c4532a'
const OCHRE = '#e0a23a'
const CREAM = '#fbf7ee'
const PAPER = '#f6efe0'
const CANVAS = '#f1e7d4'
const DISPLAY = 'Fraunces, Georgia, serif'
const SANS = '"Instrument Sans", system-ui, sans-serif'
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace'

function Chip({ x, y, w, label, tone = 'default' }: { x: number; y: number; w: number; label: string; tone?: 'default' | 'tool' | 'warm' }) {
  const styles =
    tone === 'tool'
      ? { fill: '#e6f0e8', stroke: '#b9d4c1', text: FOREST }
      : tone === 'warm'
        ? { fill: '#f8e6c4', stroke: '#ebcf9b', text: '#6b4a12' }
        : { fill: PAPER, stroke: '#ddd1ba', text: SOFT }
  return (
    <g>
      <rect x={x} y={y} width={w} height={22} rx={11} fill={styles.fill} stroke={styles.stroke} />
      <text
        x={x + w / 2}
        y={y + 14.5}
        textAnchor="middle"
        fontFamily={MONO}
        fontSize={10.5}
        fontWeight={600}
        fill={styles.text}
      >
        {label}
      </text>
    </g>
  )
}

interface AgentCardProps {
  x: number
  y: number
  w: number
  title: string
  subtitle: string
  emoji: string
  chips: { label: string; w: number; tone?: 'default' | 'tool' | 'warm' }[]
  footer?: string
  highlight?: 'forest' | 'cream'
  badge?: string
}

function AgentCard({ x, y, w, title, subtitle, emoji, chips, footer, highlight = 'cream', badge }: AgentCardProps) {
  const dark = highlight === 'forest'
  const h = 150
  const fill = dark ? FOREST : CREAM
  const stroke = dark ? 'rgba(251,247,238,0.15)' : 'rgba(27,42,35,0.14)'
  const titleColor = dark ? CREAM : INK
  const softColor = dark ? 'rgba(251,247,238,0.72)' : SOFT
  return (
    <g filter="url(#ma-shadow)">
      <rect x={x} y={y} width={w} height={h} rx={18} fill={fill} stroke={stroke} />
      <circle cx={x + 28} cy={y + 28} r={15} fill={dark ? 'rgba(251,247,238,0.14)' : '#dcebdd'} />
      <text x={x + 28} y={y + 33} textAnchor="middle" fontSize={15}>
        {emoji}
      </text>
      <text x={x + 52} y={y + 27} fontFamily={DISPLAY} fontSize={16} fontWeight={600} fill={titleColor}>
        {title}
      </text>
      <text x={x + 52} y={y + 43} fontFamily={SANS} fontSize={10.5} fill={softColor}>
        {subtitle}
      </text>
      {badge && (
        <g>
          <rect x={x + w - 70} y={y + 14} width={56} height={18} rx={9} fill={dark ? 'rgba(251,247,238,0.12)' : '#f8e6c4'} />
          <text x={x + w - 42} y={y + 26.5} textAnchor="middle" fontFamily={SANS} fontSize={9.5} fontWeight={600} fill={dark ? OCHRE : '#6b4a12'}>
            {badge}
          </text>
        </g>
      )}
      <line x1={x + 16} y1={y + 58} x2={x + w - 16} y2={y + 58} stroke={dark ? 'rgba(251,247,238,0.12)' : 'rgba(27,42,35,0.08)'} />
      {chips.map((chip, idx) => {
        const prevWidths = chips.slice(0, idx).reduce((acc, c) => acc + c.w + 8, 0)
        return <Chip key={chip.label} x={x + 16 + prevWidths} y={y + 70} w={chip.w} label={chip.label} tone={chip.tone} />
      })}
      <text x={x + 16} y={y + 112} fontFamily={SANS} fontSize={11} fill={softColor}>
        {footer ?? ''}
      </text>
    </g>
  )
}

function EdgeLabel({ x, y, text }: { x: number; y: number; text: string }) {
  const w = Math.max(46, text.length * 6.4 + 16)
  return (
    <g>
      <rect x={x - w / 2} y={y - 10} width={w} height={20} rx={10} fill={CANVAS} stroke="#d8cbb4" />
      <text x={x} y={y + 4} textAnchor="middle" fontFamily={MONO} fontSize={10} fontWeight={600} fill={SOFT}>
        {text}
      </text>
    </g>
  )
}

export default function MultiAgentDiagram({ agents }: { agents?: AgentInfo['agents'] }) {
  const count = agents?.length ?? 6
  return (
    <div className="overflow-x-auto rounded-2xl">
      <div className="min-w-[940px]">
        <svg
          viewBox="0 0 1120 560"
          className="h-auto w-full"
          role="img"
          aria-label="Grafo del equipo multiagente: supervisor que deriva a guía local (file_search), actualidad (web_search), mixto (ambas) y rutas (investigador con ambas tools que pasa notas al redactor del itinerario JSON)"
        >
          <defs>
            <filter id="ma-shadow" x="-8%" y="-8%" width="116%" height="128%">
              <feDropShadow dx="0" dy="7" stdDeviation="9" floodColor="#1b2a23" floodOpacity="0.10" />
            </filter>
            <pattern id="ma-dots" width="22" height="22" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1.1" fill="#1b2a23" opacity="0.07" />
            </pattern>
            <marker id="ma-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0.8 L9 5 L0 9.2 Z" fill={SOFT} />
            </marker>
            <marker id="ma-arrow-warm" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0.8 L9 5 L0 9.2 Z" fill={TERRACOTTA} />
            </marker>
          </defs>

          <rect x="0" y="0" width="1120" height="560" rx="26" fill={CANVAS} />
          <rect x="0" y="0" width="1120" height="560" rx="26" fill="url(#ma-dots)" />

          {/* Supervisor */}
          <g filter="url(#ma-shadow)">
            <rect x="390" y="24" width="340" height="92" rx="20" fill={FOREST} />
            <circle cx="424" cy="56" r="16" fill="rgba(251,247,238,0.14)" />
            <text x="424" y="61" textAnchor="middle" fontSize={16}>🧭</text>
            <text x="450" y="52" fontFamily={DISPLAY} fontSize={19} fontWeight={600} fill={CREAM}>Supervisor</text>
            <text x="450" y="70" fontFamily={SANS} fontSize={11.5} fill="rgba(251,247,238,0.75)">DeepSeek · clasifica la intención</text>
            <rect x="410" y="84" width="150" height="22" rx="11" fill="rgba(251,247,238,0.12)" />
            <text x="485" y="98.5" textAnchor="middle" fontFamily={MONO} fontSize={10} fontWeight={600} fill={OCHRE}>reglas + JSON</text>
            <rect x="586" y="84" width="126" height="22" rx="11" fill="rgba(251,247,238,0.12)" />
            <text x="649" y="98.5" textAnchor="middle" fontFamily={MONO} fontSize={10} fontWeight={600} fill={OCHRE}>con contexto</text>
          </g>

          {/* Arrows supervisor -> specialists */}
          <path d="M 530 116 C 500 162, 135 152, 135 196" fill="none" stroke={SOFT} strokeWidth="1.6" markerEnd="url(#ma-arrow)" />
          <path d="M 545 116 C 520 160, 400 160, 400 196" fill="none" stroke={SOFT} strokeWidth="1.6" markerEnd="url(#ma-arrow)" />
          <path d="M 575 116 C 600 160, 665 160, 665 196" fill="none" stroke={SOFT} strokeWidth="1.6" markerEnd="url(#ma-arrow)" />
          <path d="M 590 116 C 700 154, 930 152, 930 196" fill="none" stroke={TERRACOTTA} strokeWidth="1.8" markerEnd="url(#ma-arrow-warm)" />
          <EdgeLabel x={260} y={158} text="guia" />
          <EdgeLabel x={462} y={166} text="actualidad" />
          <EdgeLabel x={635} y={166} text="mixto" />
          <EdgeLabel x={842} y={158} text="ruta" />

          {/* Specialists */}
          <AgentCard
            x={20}
            y={200}
            w={230}
            emoji="📘"
            title="Guía local"
            subtitle="Lugares, precios, rutas"
            chips={[{ label: 'file_search', w: 98, tone: 'tool' }]}
            footer="Solo guía PDF · presupuesto 1"
            badge="agente"
          />
          <AgentCard
            x={285}
            y={200}
            w={230}
            emoji="🌤️"
            title="Actualidad"
            subtitle="Clima, eventos, novedades"
            chips={[{ label: 'web_search', w: 98, tone: 'tool' }]}
            footer="Solo web · presupuesto 1"
            badge="agente"
          />
          <AgentCard
            x={550}
            y={200}
            w={230}
            emoji="🧩"
            title="Mixto"
            subtitle="Lugar + dato actual"
            chips={[
              { label: 'file_search', w: 92, tone: 'tool' },
              { label: 'web_search', w: 92, tone: 'tool' },
            ]}
            footer="Ambas tools · presupuesto 2"
            badge="agente"
          />
          <AgentCard
            x={815}
            y={200}
            w={285}
            emoji="🔎"
            title="Rutas · investigador"
            subtitle="Reúne notas (tokens ocultos)"
            chips={[
              { label: 'file_search', w: 92, tone: 'tool' },
              { label: 'web_search', w: 92, tone: 'tool' },
            ]}
            footer="Presupuesto 2 · 1 ronda de tools"
          />

          {/* Rutas: investigador -> redactor */}
          <path d="M 958 350 V 402" fill="none" stroke={TERRACOTTA} strokeWidth="1.8" markerEnd="url(#ma-arrow-warm)" />
          <EdgeLabel x={1012} y={378} text="notas" />

          <g filter="url(#ma-shadow)">
            <rect x="815" y="404" width="285" height="104" rx="18" fill={CREAM} stroke="#e7c9ba" />
            <circle cx="843" cy="432" r="15" fill="#f8ded2" />
            <text x="843" y="437" textAnchor="middle" fontSize={15}>✍️</text>
            <text x="867" y="431" fontFamily={DISPLAY} fontSize={16} fontWeight={600} fill={INK}>Rutas · redactor</text>
            <text x="867" y="447" fontFamily={SANS} fontSize={10.5} fill={SOFT}>Sin tools · escribe la respuesta final</text>
            <line x1="831" y1="462" x2="1084" y2="462" stroke="rgba(27,42,35,0.08)" />
            <Chip x={831} y={472} w={122} label="texto + JSON ruta" tone="default" />
            <Chip x={961} y={472} w={118} label="validado backend" tone="warm" />
          </g>

          {/* Notas / leyenda */}
          <g>
            <rect x="20" y="404" width="760" height="104" rx="18" fill={CREAM} stroke="rgba(27,42,35,0.12)" />
            <text x="40" y="430" fontFamily={DISPLAY} fontSize={15} fontWeight={600} fill={INK}>
              Mismo contrato SSE para todos
            </text>
            <text x="40" y="450" fontFamily={SANS} fontSize={11.5} fill={SOFT}>
              El backend traduce los eventos del grafo a: agent · tool_start · tool_done · citations · itinerary · token · done
            </text>
            <Chip x={40} y={464} w={128} label="agent = Guía local" tone="default" />
            <Chip x={176} y={464} w={122} label="agent = Actualidad" tone="default" />
            <Chip x={306} y={464} w={150} label="agent = Guía + actualidad" tone="default" />
            <Chip x={464} y={464} w={104} label="agent = Rutas" tone="warm" />
            <text x="582" y="479" fontFamily={SANS} fontSize={10.5} fill={SOFT}>
              {count} nodos en el equipo
            </text>
          </g>

          {/* Footer */}
          <text x="20" y="540" fontFamily={SANS} fontSize={11} fill={SOFT}>
            Los especialistas con tools repiten agent ⇄ tools hasta agotar su presupuesto; después responden sin herramientas.
          </text>
          <text x="1100" y="540" textAnchor="end" fontFamily={DISPLAY} fontStyle="italic" fontSize={13} fill={SOFT}>
            Guía Local · grafo multiagente LangGraph
          </text>
        </svg>
      </div>
    </div>
  )
}

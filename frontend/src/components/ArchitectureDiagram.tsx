/**
 * Diagrama de arquitectura de Guía Local (SVG propio, sin librerías).
 * Stack agnóstico de proveedor: login propio (JWT), FastAPI + loop de tools,
 * modelo compatible con OpenAI, RAG local con pgvector y búsqueda web SearXNG.
 */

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

type Tone = 'local' | 'planned'

function Chip({
  x,
  y,
  w,
  label,
  tone = 'local',
}: {
  x: number
  y: number
  w: number
  label: string
  tone?: Tone
}) {
  const style =
    tone === 'planned'
      ? { fill: '#ece5d7', stroke: '#d8cdb8', text: '#6b7a72' }
      : { fill: PAPER, stroke: '#ddd1ba', text: SOFT }
  return (
    <g>
      <rect x={x} y={y} width={w} height={24} rx={12} fill={style.fill} stroke={style.stroke} />
      <text
        x={x + w / 2}
        y={y + 16}
        textAnchor="middle"
        fontFamily={SANS}
        fontSize={11.5}
        fontWeight={500}
        fill={style.text}
      >
        {label}
      </text>
    </g>
  )
}

function Badge({ x, y, tone }: { x: number; y: number; tone: Tone }) {
  const style =
    tone === 'planned'
      ? { fill: '#d9d0bf', text: SOFT, label: '3C' }
      : { fill: '#dcebdd', text: FOREST, label: 'local' }
  return (
    <g>
      <rect x={x} y={y} width={44} height={20} rx={10} fill={style.fill} />
      <text
        x={x + 22}
        y={y + 14}
        textAnchor="middle"
        fontFamily={SANS}
        fontSize={10.5}
        fontWeight={700}
        letterSpacing={0.4}
        fill={style.text}
      >
        {style.label}
      </text>
    </g>
  )
}

function Card({
  x,
  y,
  w,
  h,
  emoji,
  iconBg,
  title,
  tone,
  badgeAt,
  titleSize = 17,
}: {
  x: number
  y: number
  w: number
  h: number
  emoji: string
  iconBg: string
  title: string
  tone: Tone
  badgeAt: [number, number]
  titleSize?: number
}) {
  return (
    <g filter="url(#gl-shadow)">
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={22}
        fill={CREAM}
        stroke="rgba(27,42,35,0.14)"
        strokeWidth={1}
      />
      <circle cx={x + 30} cy={y + 30} r={16} fill={iconBg} />
      <text x={x + 30} y={y + 36} textAnchor="middle" fontSize={16}>
        {emoji}
      </text>
      <text
        x={x + 56}
        y={y + 29}
        fontFamily={DISPLAY}
        fontSize={titleSize}
        fontWeight={600}
        fill={INK}
      >
        {title}
      </text>
      <Badge x={badgeAt[0]} y={badgeAt[1]} tone={tone} />
    </g>
  )
}

export default function ArchitectureDiagram({
  provider = 'DeepSeek',
  model = 'deepseek-flash',
}: {
  provider?: string
  model?: string
} = {}) {
  return (
    <div className="overflow-x-auto rounded-2xl">
      <div className="min-w-[920px]">
        <svg
          viewBox="0 0 1200 648"
          className="h-auto w-full"
          role="img"
          aria-label="Diagrama de arquitectura de Guía Local: navegador con React SPA, login propio con JWT, backend FastAPI con loop de tool calling, modelo LLM agnóstico, PostgreSQL con pgvector y búsqueda web SearXNG"
        >
          <defs>
            <filter id="gl-shadow" x="-10%" y="-10%" width="120%" height="130%">
              <feDropShadow dx="0" dy="8" stdDeviation="10" floodColor="#1b2a23" floodOpacity="0.10" />
            </filter>
            <pattern id="gl-dots" width="22" height="22" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1.1" fill="#1b2a23" opacity="0.08" />
            </pattern>
            <marker
              id="gl-arrow"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M0 0.8 L9 5 L0 9.2 Z" fill={SOFT} />
            </marker>
            <marker
              id="gl-arrow-warm"
              viewBox="0 0 10 10"
              refX="8.5"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M0 0.8 L9 5 L0 9.2 Z" fill={TERRACOTTA} />
            </marker>
          </defs>

          {/* Lienzo con textura de puntos */}
          <rect x="0" y="0" width="1200" height="648" rx="26" fill={CANVAS} />
          <rect x="0" y="0" width="1200" height="648" rx="26" fill="url(#gl-dots)" />

          {/* ============ Conectores (se dibujan antes que las tarjetas) ============ */}

          {/* Login propio <-> Frontend (login / sesión) */}
          <line
            x1="214"
            y1="146"
            x2="214"
            y2="222"
            stroke={SOFT}
            strokeWidth="1.6"
            markerStart="url(#gl-arrow)"
            markerEnd="url(#gl-arrow)"
          />
          <rect x="224" y="165" width="128" height="36" rx="12" fill={CANVAS} />
          <text x="230" y="180" fontFamily={SANS} fontSize="11" fontWeight="600" fill={INK}>
            login + token
          </text>
          <text x="230" y="194" fontFamily={SANS} fontSize="10.5" fill={SOFT}>
            email + contraseña
          </text>

          {/* Login propio -> Backend (validación del JWT) */}
          <path
            d="M 394 90 C 545 90, 600 128, 600 212"
            fill="none"
            stroke={FOREST}
            strokeWidth="1.6"
            markerEnd="url(#gl-arrow)"
          />
          <rect x="464" y="108" width="138" height="20" rx="10" fill={CANVAS} />
          <text x="470" y="122" fontFamily={SANS} fontSize="11" fontWeight="600" fill={FOREST}>
            firma JWT (HS256)
          </text>

          {/* Frontend <-> Backend (API + SSE) */}
          <line
            x1="364"
            y1="312"
            x2="470"
            y2="312"
            stroke={SOFT}
            strokeWidth="1.6"
            markerEnd="url(#gl-arrow)"
          />
          <text x="417" y="302" textAnchor="middle" fontFamily={SANS} fontSize="10.5" fontWeight="600" fill={INK}>
            HTTPS + Bearer
          </text>
          <line
            x1="470"
            y1="352"
            x2="364"
            y2="352"
            stroke={SOFT}
            strokeWidth="1.6"
            markerEnd="url(#gl-arrow)"
          />
          <text x="417" y="370" textAnchor="middle" fontFamily={SANS} fontSize="10.5" fontWeight="600" fill={INK}>
            SSE · tokens
          </text>

          {/* Backend <-> LLM agnóstico */}
          <line
            x1="740"
            y1="290"
            x2="850"
            y2="188"
            stroke={SOFT}
            strokeWidth="1.6"
            markerStart="url(#gl-arrow)"
            markerEnd="url(#gl-arrow)"
          />
          <rect x="723" y="222" width="144" height="22" rx="11" fill={CANVAS} />
          <text x="795" y="237" textAnchor="middle" fontFamily={SANS} fontSize="11" fontWeight="600" fill={INK}>
            OpenAI API · stream
          </text>

          {/* Backend <-> PostgreSQL */}
          <line
            x1="740"
            y1="366"
            x2="850"
            y2="392"
            stroke={SOFT}
            strokeWidth="1.6"
            markerStart="url(#gl-arrow)"
            markerEnd="url(#gl-arrow)"
          />
          <rect x="752" y="358" width="86" height="22" rx="11" fill={CANVAS} />
          <text x="795" y="373" textAnchor="middle" fontFamily={SANS} fontSize="11" fontWeight="600" fill={INK}>
            SQL
          </text>

          {/* ============ Tarjetas ============ */}

          {/* Login propio */}
          <Card
            x={64}
            y={34}
            w={330}
            h={112}
            emoji="🛡️"
            iconBg="#f8ded2"
            title="Login propio · JWT"
            tone="local"
            badgeAt={[340, 48]}
            titleSize={15.5}
          />
          <text x="120" y="84" fontFamily={SANS} fontSize="12.5" fill={SOFT}>
            Cuentas propias en PostgreSQL
          </text>
          <Chip x={120} y={94} w={104} label="scrypt + salt" />
          <Chip x={230} y={94} w={94} label="JWT HS256" />
          <Chip x={330} y={94} w={52} label="Bearer" />

          {/* Frontend */}
          <Card
            x={64}
            y={222}
            w={300}
            h={214}
            emoji="🧭"
            iconBg="#dcebdd"
            title="Frontend · SPA"
            tone="local"
            badgeAt={[306, 238]}
          />
          <text x="86" y="286" fontFamily={SANS} fontSize="12.5" fill={SOFT}>
            Chat, historial, rutas y mapa
          </text>
          <Chip x={86} y={302} w={66} label="React 19" />
          <Chip x={158} y={302} w={76} label="TypeScript" />
          <Chip x={240} y={302} w={58} label="Vite 8" />
          <Chip x={86} y={332} w={82} label="Tailwind v4" />
          <Chip x={174} y={332} w={106} label="React Router 7" />
          <Chip x={86} y={362} w={100} label="Leaflet + OSM" />
          <Chip x={192} y={362} w={86} label="JWT local" />
          <text x="86" y="414" fontFamily={SANS} fontSize="11" fill="#6b7a72">
            http://localhost:5174 · pnpm dev
          </text>

          {/* Backend */}
          <Card
            x={470}
            y={212}
            w={270}
            h={236}
            emoji="⚙️"
            iconBg="#dcebdd"
            title="Backend · FastAPI"
            tone="local"
            badgeAt={[682, 228]}
          />
          <text x="490" y="276" fontFamily={SANS} fontSize="12.5" fill={SOFT}>
            API, SSE y loop de tools
          </text>
          <Chip x={490} y={292} w={78} label="Python 3.13" />
          <Chip x={574} y={292} w={62} label="FastAPI" />
          <Chip x={642} y={292} w={80} label="SQLAlchemy 2" />
          <Chip x={490} y={322} w={64} label="Alembic" />
          <Chip x={560} y={322} w={80} label="openai SDK" />
          <Chip x={646} y={322} w={74} label="uvicorn" />
          <Chip x={490} y={352} w={116} label="PyJWT · auth propia" />
          <text x="490" y="404" fontFamily={SANS} fontSize="11.5" fill={SOFT}>
            Guarda antes de llamar al modelo
          </text>
          <text x="490" y="420" fontFamily={SANS} fontSize="11.5" fill={SOFT}>
            y filtra todo por user_id
          </text>

          {/* LLM agnóstico */}
          <Card
            x={850}
            y={56}
            w={310}
            h={196}
            emoji="✨"
            iconBg="#f8e6c4"
            title="LLM agnóstico"
            tone="local"
            badgeAt={[1100, 62]}
          />
          <text x="906" y="98" fontFamily={SANS} fontSize="12.5" fill={SOFT}>
            API compatible con OpenAI
          </text>
          <text x="866" y="126" fontFamily={SANS} fontSize="13" fontWeight="700" fill={INK}>
            {provider} · {model}
          </text>
          <Chip x={866} y={138} w={98} label="Tool calling" />
          <Chip x={970} y={138} w={116} label="file_search · PDF" />
          <Chip x={866} y={168} w={124} label="web_search · SearXNG" />
          <Chip x={996} y={168} w={116} label="texto + JSON ruta" />
          <Chip x={866} y={200} w={160} label="embeddings ONNX en CPU" />
          <text x="866" y="242" fontFamily={SANS} fontSize="10.5" fill="#6b7a72">
            LLM_BASE_URL · LLM_MODEL
          </text>

          {/* PostgreSQL */}
          <Card
            x={850}
            y={324}
            w={310}
            h={170}
            emoji="🗄️"
            iconBg="#dcebdd"
            title="PostgreSQL 16"
            tone="local"
            badgeAt={[1100, 330]}
          />
          <text x="906" y="366" fontFamily={SANS} fontSize="12.5" fill={SOFT}>
            Historial por usuario
          </text>
          <Chip x={866} y={380} w={46} label="users" />
          <Chip x={918} y={380} w={94} label="conversations" />
          <Chip x={1018} y={380} w={68} label="messages" />
          <Chip x={866} y={410} w={76} label="itineraries" />
          <Chip x={948} y={410} w={176} label="pgvector · documents" />
          <text x="866" y="456" fontFamily={SANS} fontSize="10.5" fill="#6b7a72">
            Soft delete · índice (conversación, fecha)
          </text>

          {/* ============ Leyenda ============ */}
          <g>
            <rect x="64" y="556" width="1096" height="56" rx="18" fill={CREAM} stroke="rgba(27,42,35,0.12)" />
            <circle cx="92" cy="584" r="5" fill="#2f6a54" />
            <text x="104" y="588" fontFamily={SANS} fontSize="12" fontWeight="600" fill={INK}>
              Stack agnóstico · corre en local o en cualquier VPS
            </text>
            <circle cx="474" cy="584" r="5" fill="#b9ad98" />
            <text x="486" y="588" fontFamily={SANS} fontSize="12" fontWeight="600" fill={INK}>
              Sin Azure / GCP / AWS de IA
            </text>
            <text
              x="1132"
              y="588"
              textAnchor="end"
              fontFamily={DISPLAY}
              fontStyle="italic"
              fontSize="14"
              fill={SOFT}
            >
              Guía Local · mapa del sistema
            </text>
          </g>

          {/* Brújula decorativa */}
          <g opacity="0.5">
            <circle cx="1132" cy="26" r="3" fill={TERRACOTTA} />
            <circle cx="1120" cy="26" r="2" fill={OCHRE} />
            <circle cx="1144" cy="26" r="2" fill={FOREST} />
          </g>
        </svg>
      </div>
    </div>
  )
}

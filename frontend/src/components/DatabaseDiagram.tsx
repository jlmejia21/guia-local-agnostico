/**
 * Diagrama entidad-relación de la base de datos de Guía Local (SVG propio).
 * Tablas: users, conversations, messages, itineraries, documents, document_chunks — y sus relaciones 1—N.
 */

const INK = '#1b2a23'
const SOFT = '#40534a'
const FOREST = '#1f4a3a'
const OCHRE = '#e0a23a'
const CREAM = '#fbf7ee'
const CANVAS = '#f1e7d4'
const MUTED = '#6b7a72'
const DISPLAY = 'Fraunces, Georgia, serif'
const SANS = '"Instrument Sans", system-ui, sans-serif'
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace'

type Key = 'PK' | 'FK' | 'UQ'

interface Column {
  name: string
  type: string
  key?: Key
}

interface TableDef {
  id: string
  x: number
  y: number
  w: number
  title: string
  emoji: string
  cols: Column[]
}

const HEADER = 44
const ROW = 26
const PAD_BOTTOM = 12

const TABLES: TableDef[] = [
  {
    id: 'users',
    x: 56,
    y: 56,
    w: 300,
    title: 'users',
    emoji: '👤',
    cols: [
      { name: 'id', type: 'uuid', key: 'PK' },
      { name: 'password_hash', type: 'text' },
      { name: 'email', type: 'text', key: 'UQ' },
      { name: 'display_name', type: 'text' },
      { name: 'created_at', type: 'timestamptz' },
      { name: 'last_login_at', type: 'timestamptz?' },
    ],
  },
  {
    id: 'conversations',
    x: 430,
    y: 56,
    w: 320,
    title: 'conversations',
    emoji: '💬',
    cols: [
      { name: 'id', type: 'uuid', key: 'PK' },
      { name: 'user_id', type: 'uuid', key: 'FK' },
      { name: 'title', type: 'varchar(200)' },
      { name: 'created_at', type: 'timestamptz' },
      { name: 'updated_at', type: 'timestamptz' },
      { name: 'deleted_at', type: 'timestamptz?' },
    ],
  },
  {
    id: 'messages',
    x: 826,
    y: 56,
    w: 318,
    title: 'messages',
    emoji: '✉️',
    cols: [
      { name: 'id', type: 'uuid', key: 'PK' },
      { name: 'conversation_id', type: 'uuid', key: 'FK' },
      { name: 'role', type: 'varchar(16)' },
      { name: 'content', type: 'text' },
      { name: 'status', type: 'varchar(16)' },
      { name: 'itinerary_id', type: 'varchar(100)?', key: 'FK' },
      { name: 'tools', type: 'jsonb' },
      { name: 'citations', type: 'jsonb' },
      { name: 'latency_ms', type: 'int?' },
      { name: 'llm_response_id', type: 'text?' },
      { name: 'created_at', type: 'timestamptz' },
    ],
  },
  {
    id: 'itineraries',
    x: 240,
    y: 430,
    w: 360,
    title: 'itineraries',
    emoji: '🗺️',
    cols: [
      { name: 'id', type: 'varchar(100) · slug', key: 'PK' },
      { name: 'user_id', type: 'uuid', key: 'FK' },
      { name: 'conversation_id', type: 'uuid?', key: 'FK' },
      { name: 'title', type: 'varchar(200)' },
      { name: 'data', type: 'jsonb' },
      { name: 'created_at', type: 'timestamptz' },
    ],
  },
  {
    id: 'documents',
    x: 56,
    y: 690,
    w: 360,
    title: 'documents',
    emoji: '📄',
    cols: [
      { name: 'id', type: 'uuid', key: 'PK' },
      { name: 'filename', type: 'varchar(255)' },
      { name: 'sha256', type: 'char(64)', key: 'UQ' },
      { name: 'pages · chunks', type: 'int' },
      { name: 'status', type: 'varchar(16)' },
      { name: 'created_at', type: 'timestamptz' },
    ],
  },
  {
    id: 'document_chunks',
    x: 480,
    y: 690,
    w: 476,
    title: 'document_chunks',
    emoji: '🧩',
    cols: [
      { name: 'id', type: 'uuid', key: 'PK' },
      { name: 'document_id', type: 'uuid', key: 'FK' },
      { name: 'chunk_index', type: 'int' },
      { name: 'page', type: 'int' },
      { name: 'content', type: 'text' },
      { name: 'embedding', type: 'vector(384)' },
    ],
  },
]

function tableHeight(table: TableDef): number {
  return HEADER + 6 + table.cols.length * ROW + PAD_BOTTOM
}

function rowCenterY(table: TableDef, columnName: string): number {
  const index = table.cols.findIndex((c) => c.name === columnName)
  return table.y + HEADER + 6 + Math.max(index, 0) * ROW + ROW / 2
}

function KeyBadge({ x, y, kind }: { x: number; y: number; kind: Key }) {
  const style =
    kind === 'PK'
      ? { fill: OCHRE, text: INK }
      : kind === 'FK'
        ? { fill: '#f8ded2', text: '#9d3f1e' }
        : { fill: '#dcebdd', text: FOREST }
  return (
    <g>
      <rect x={x} y={y - 9} width={24} height={18} rx={6} fill={style.fill} />
      <text
        x={x + 12}
        y={y + 3.5}
        textAnchor="middle"
        fontFamily={MONO}
        fontSize={9.5}
        fontWeight={700}
        fill={style.text}
      >
        {kind}
      </text>
    </g>
  )
}

function TableBox({ table }: { table: TableDef }) {
  const { x, y, w, title, emoji, cols } = table
  const h = tableHeight(table)
  return (
    <g filter="url(#db-shadow)">
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={16}
        fill={CREAM}
        stroke="rgba(27,42,35,0.14)"
      />
      {/* Cabecera verde */}
      <path
        d={`M ${x + 16} ${y} H ${x + w - 16} Q ${x + w} ${y} ${x + w} ${y + 16} V ${y + HEADER} H ${x} V ${y + 16} Q ${x} ${y} ${x + 16} ${y} Z`}
        fill={FOREST}
      />
      <rect x={x} y={y + HEADER} width={w} height={1} fill="rgba(27,42,35,0.10)" />
      <circle cx={x + 26} cy={y + 22} r={13} fill="rgba(251,247,238,0.14)" />
      <text x={x + 26} y={y + 27} textAnchor="middle" fontSize={13}>
        {emoji}
      </text>
      <text x={x + 46} y={y + 28} fontFamily={DISPLAY} fontSize={16.5} fontWeight={600} fill={CREAM}>
        {title}
      </text>

      {cols.map((col, i) => {
        const rowTop = y + HEADER + 6 + i * ROW
        const mid = rowTop + ROW / 2
        const isNullable = col.type.endsWith('?')
        return (
          <g key={col.name}>
            {i > 0 && (
              <line
                x1={x + 12}
                y1={rowTop}
                x2={x + w - 12}
                y2={rowTop}
                stroke="rgba(27,42,35,0.06)"
              />
            )}
            {col.key ? (
              <KeyBadge x={x + 12} y={mid} kind={col.key} />
            ) : (
              <circle cx={x + 24} cy={mid} r={2} fill="rgba(27,42,35,0.18)" />
            )}
            <text
              x={x + 44}
              y={mid + 4}
              fontFamily={MONO}
              fontSize={12}
              fontWeight={col.key ? 600 : 400}
              fill={col.key ? INK : SOFT}
            >
              {col.name}
            </text>
            <text
              x={x + w - 14}
              y={mid + 4}
              textAnchor="end"
              fontFamily={MONO}
              fontSize={10.5}
              fill={MUTED}
            >
              {col.type.replace(/\?$/, '') + (isNullable ? '?' : '')}
            </text>
          </g>
        )
      })}
    </g>
  )
}

function Cardinality({ cx, cy, label }: { cx: number; cy: number; label: string }) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={10} fill={CANVAS} stroke={SOFT} strokeWidth={1.3} />
      <text
        x={cx}
        y={cy + 3.6}
        textAnchor="middle"
        fontFamily={SANS}
        fontSize={10.5}
        fontWeight={700}
        fill={INK}
      >
        {label}
      </text>
    </g>
  )
}

export default function DatabaseDiagram() {
  const users = TABLES[0]
  const conversations = TABLES[1]
  const messages = TABLES[2]
  const itineraries = TABLES[3]
  const documents = TABLES[4]
  const chunks = TABLES[5]

  const yConvToMsg = rowCenterY(messages, 'conversation_id')
  const yItinToMsg = rowCenterY(messages, 'itinerary_id')
  const yUserToConv = rowCenterY(conversations, 'user_id')
  const yItinUser = rowCenterY(itineraries, 'user_id')
  const yDocToChunk = rowCenterY(chunks, 'document_id')

  return (
    <div className="overflow-x-auto rounded-2xl">
      <div className="min-w-[920px]">
        <svg
          viewBox="0 0 1200 1010"
          className="h-auto w-full"
          role="img"
          aria-label="Diagrama entidad-relación: users 1 a N conversations, users 1 a N itineraries, conversations 1 a N messages, itineraries 1 a N messages, documents 1 a N document_chunks"
        >
          <defs>
            <filter id="db-shadow" x="-8%" y="-8%" width="116%" height="124%">
              <feDropShadow dx="0" dy="7" stdDeviation="9" floodColor="#1b2a23" floodOpacity="0.10" />
            </filter>
            <pattern id="db-dots" width="22" height="22" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1.1" fill="#1b2a23" opacity="0.07" />
            </pattern>
          </defs>

          {/* Lienzo */}
          <rect x="0" y="0" width="1200" height="1010" rx="26" fill={CANVAS} />
          <rect x="0" y="0" width="1200" height="1010" rx="26" fill="url(#db-dots)" />

          {/* ============ Relaciones (antes de las tablas) ============ */}

          {/* users 1 -> N conversations */}
          <line
            x1={users.x + users.w}
            y1={yUserToConv}
            x2={conversations.x}
            y2={yUserToConv}
            stroke={SOFT}
            strokeWidth={1.6}
          />
          <Cardinality cx={users.x + users.w + 16} cy={yUserToConv} label="1" />
          <Cardinality cx={conversations.x - 17} cy={yUserToConv} label="N" />

          {/* conversations 1 -> N messages */}
          <line
            x1={conversations.x + conversations.w}
            y1={yConvToMsg}
            x2={messages.x}
            y2={yConvToMsg}
            stroke={SOFT}
            strokeWidth={1.6}
          />
          <Cardinality cx={conversations.x + conversations.w + 17} cy={yConvToMsg} label="1" />
          <Cardinality cx={messages.x - 17} cy={yConvToMsg} label="N" />

          {/* users 1 -> N itineraries */}
          <path
            d={`M 206 ${users.y + tableHeight(users)} V ${yItinUser} H ${itineraries.x}`}
            fill="none"
            stroke={SOFT}
            strokeWidth={1.6}
          />
          <Cardinality cx={206} cy={users.y + tableHeight(users) + 18} label="1" />
          <Cardinality cx={itineraries.x - 16} cy={yItinUser} label="N" />

          {/* itineraries 1 -> N messages (messages.itinerary_id, opcional) */}
          <path
            d={`M ${messages.x} ${yItinToMsg} H 790 V ${yItinUser} H ${itineraries.x + itineraries.w}`}
            fill="none"
            stroke={SOFT}
            strokeWidth={1.6}
          />
          <Cardinality cx={messages.x - 16} cy={yItinToMsg} label="N" />
          <Cardinality cx={itineraries.x + itineraries.w + 16} cy={yItinUser} label="1" />
          <rect x="797" y={yItinToMsg - 11} width="22" height="22" rx="11" fill={CANVAS} />
          <text
            x="808"
            y={yItinToMsg + 4}
            textAnchor="middle"
            fontFamily={SANS}
            fontSize={10.5}
            fontWeight={700}
            fill="#9d3f1e"
          >
            ?
          </text>

          {/* documents 1 -> N document_chunks */}
          <line
            x1={documents.x + documents.w}
            y1={yDocToChunk}
            x2={chunks.x}
            y2={yDocToChunk}
            stroke={SOFT}
            strokeWidth={1.6}
          />
          <Cardinality cx={documents.x + documents.w + 16} cy={yDocToChunk} label="1" />
          <Cardinality cx={chunks.x - 17} cy={yDocToChunk} label="N" />

          {/* ============ Tablas ============ */}
          {TABLES.map((table) => (
            <TableBox key={table.id} table={table} />
          ))}

          {/* ============ Leyenda ============ */}
          <g>
            <rect
              x="56"
              y="952"
              width="1088"
              height="36"
              rx="12"
              fill={CREAM}
              stroke="rgba(27,42,35,0.12)"
            />
            <KeyBadge x={76} y={970} kind="PK" />
            <text x="106" y="974" fontFamily={SANS} fontSize="11.5" fontWeight="600" fill={INK}>
              Clave primaria
            </text>
            <KeyBadge x={214} y={970} kind="FK" />
            <text x="244" y="974" fontFamily={SANS} fontSize="11.5" fontWeight="600" fill={INK}>
              Clave foránea
            </text>
            <KeyBadge x={350} y={970} kind="UQ" />
            <text x="380" y="974" fontFamily={SANS} fontSize="11.5" fontWeight="600" fill={INK}>
              Único
            </text>
            <text x="442" y="974" fontFamily={SANS} fontSize="11.5" fill={SOFT}>
              · <tspan fontFamily={MONO} fontSize="11">?</tspan> = nullable · <tspan fontWeight={700}>1—N</tspan> uno a muchos
            </text>
            <text
              x="1128"
              y="974"
              textAnchor="end"
              fontFamily={DISPLAY}
              fontStyle="italic"
              fontSize="13.5"
              fill={SOFT}
            >
              PostgreSQL 16 + pgvector · Alembic · 6 tablas
            </text>
          </g>
        </svg>
      </div>
    </div>
  )
}

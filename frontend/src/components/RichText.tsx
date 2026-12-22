import type { ReactNode } from 'react'

/** Mini-render de markdown: párrafos separados por línea en blanco y **negritas**. */
function renderInline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      )
    }
    return <span key={i}>{part}</span>
  })
}

// Marcadores de cita tipo 【web:1】 que el modelo puede dejar en el texto
const CITATION_MARKER = /【[^【】]{1,30}】/g

export default function RichText({ text }: { text: string }) {
  const clean = text.replace(CITATION_MARKER, '').replace(/[ \t]+([.,;:!?])/g, '$1')
  const paragraphs = clean.split(/\n{2,}/).filter((p) => p.trim().length > 0)
  return (
    <div className="space-y-3 text-[15px] leading-relaxed text-ink-soft">
      {paragraphs.map((p, i) => (
        <p key={i}>
          {renderInline(p)}
          {i === paragraphs.length - 1 ? '' : null}
        </p>
      ))}
    </div>
  )
}

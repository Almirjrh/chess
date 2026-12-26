// Modo de desenho de setas e círculos no tabuleiro (pelo toque, sem botão direito).
import { useState } from 'react'

export type Brush = 'green' | 'red' | 'blue' | 'yellow'

export interface DrawState {
  active: boolean
  brush: Brush
  /** Incrementa para apagar tudo que foi desenhado */
  clear: number
}

const BRUSHES: { key: Brush; color: string; name: string }[] = [
  { key: 'green', color: '#15781b', name: 'Verde' },
  { key: 'red', color: '#882020', name: 'Vermelho' },
  { key: 'blue', color: '#003088', name: 'Azul' },
  { key: 'yellow', color: '#e68f00', name: 'Amarelo' },
]

export function useDrawing() {
  const [draw, setDraw] = useState<DrawState>({ active: false, brush: 'green', clear: 0 })
  return {
    draw,
    toggle: () => setDraw((d) => ({ ...d, active: !d.active })),
    close: () => setDraw((d) => ({ ...d, active: false })),
    setBrush: (brush: Brush) => setDraw((d) => ({ ...d, brush })),
    clear: () => setDraw((d) => ({ ...d, clear: d.clear + 1 })),
  }
}

/** Botão que liga/desliga o modo de desenho. */
export function DrawButton({ draw, toggle }: Pick<ReturnType<typeof useDrawing>, 'draw' | 'toggle'>) {
  return (
    <button className={`btn draw-toggle ${draw.active ? 'on' : ''}`} onClick={toggle} title="Desenhar setas">
      ✏️
    </button>
  )
}

/** Barra de cores e "apagar", visível só com o modo de desenho ligado. */
export function DrawTools({ draw, setBrush, clear, close }: ReturnType<typeof useDrawing>) {
  if (!draw.active) return null
  return (
    <div className="draw-tools">
      <div className="draw-row">
        {BRUSHES.map((b) => (
          <button
            key={b.key}
            className={`brush-dot ${draw.brush === b.key ? 'active' : ''}`}
            style={{ background: b.color }}
            onClick={() => setBrush(b.key)}
            aria-label={b.name}
          />
        ))}
        <button className="btn small" onClick={clear}>
          🗑 Apagar
        </button>
        <button className="btn small primary" onClick={close}>
          Pronto
        </button>
      </div>
      <div className="muted small">Arraste de uma casa a outra para uma seta · toque numa casa para um círculo</div>
    </div>
  )
}

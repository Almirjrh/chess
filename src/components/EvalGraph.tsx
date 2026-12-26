// Gráfico da chance de vitória das brancas ao longo da partida. Tocar/arrastar leva ao lance.
import { useRef } from 'react'
import type { MoveClass, PosEval } from '../lib/db'
import { CLASS_INFO, whiteWin } from '../lib/review'
import type { Color } from '../lib/chess'

interface Props {
  evals: PosEval[]
  classes: MoveClass[]
  /** Lances destacados com um ponto (os seus erros) */
  marked: (ply: number) => boolean
  current: number
  orientation: Color
  onSelect: (index: number) => void
}

const W = 600
const H = 80

export function EvalGraph({ evals, classes, marked, current, orientation, onSelect }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const n = Math.max(1, evals.length - 1)
  const x = (i: number) => (i / n) * W
  // Com as pretas, inverte: a sua vantagem fica sempre para cima
  const y = (e: PosEval) => {
    const w = whiteWin(e)
    return ((orientation === 'white' ? 100 - w : w) / 100) * H
  }

  const line = evals.map((e, i) => `${x(i).toFixed(1)},${y(e).toFixed(1)}`).join(' ')
  const myArea = `M0,${H} L${line.replace(/ /g, ' L')} L${W},${H} Z`

  const pick = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const i = Math.round(((clientX - r.left) / r.width) * n)
    onSelect(Math.max(0, Math.min(evals.length - 1, i)))
  }

  return (
    <div
      ref={ref}
      className="eval-graph"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        pick(e.clientX)
      }}
      onPointerMove={(e) => e.buttons && pick(e.clientX)}
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <rect width={W} height={H} className={orientation === 'white' ? 'eg-dark' : 'eg-light'} />
        <path d={myArea} className={orientation === 'white' ? 'eg-light' : 'eg-dark'} />
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="eg-mid" vectorEffect="non-scaling-stroke" />
        <line x1={x(current)} x2={x(current)} y1={0} y2={H} className="eg-cursor" vectorEffect="non-scaling-stroke" />
      </svg>
      {/* Pontos fora do SVG para não ficarem achatados quando o gráfico estica */}
      {classes.map((c, ply) =>
        marked(ply) ? (
          <span
            key={ply}
            className="eg-dot"
            style={{ left: `${(x(ply + 1) / W) * 100}%`, top: `${(y(evals[ply + 1]) / H) * 100}%`, background: CLASS_INFO[c].color }}
          />
        ) : null,
      )}
    </div>
  )
}

import { useState } from 'react'
import type { Game } from '../lib/db'
import { formatDate } from '../lib/games'

const W = 320
const H = 150
const PAD = { l: 34, r: 10, t: 10, b: 16 }
const RESULT = { win: 'vitória', loss: 'derrota', draw: 'empate' }

/** Rating das Rápidas partida a partida, com a linha da meta. Toque no gráfico para ver cada partida. */
export function RatingChart({ games, goal }: { games: Game[]; goal: number }) {
  const list = [...games].sort((a, b) => a.endTime - b.endTime)
  const [sel, setSel] = useState<number | null>(null)
  if (list.length < 2) return null

  const ratings = list.map((g) => g.myRating)
  const lo = Math.floor((Math.min(...ratings) - 20) / 50) * 50
  const hi = Math.ceil((Math.max(goal, ...ratings) + 10) / 50) * 50
  const x = (i: number) => PAD.l + (i / (list.length - 1)) * (W - PAD.l - PAD.r)
  const y = (r: number) => PAD.t + (1 - (r - lo) / (hi - lo)) * (H - PAD.t - PAD.b)
  const path = ratings.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r).toFixed(1)}`).join(' ')
  const ticks = [lo, Math.round((lo + hi) / 2 / 50) * 50, hi].filter((t, i, a) => a.indexOf(t) === i && Math.abs(t - goal) > (hi - lo) * 0.08)
  const best = Math.max(...ratings)
  const last = list.length - 1
  const shown = sel ?? last
  const g = list[shown]

  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - box.left) / box.width) * W
    const i = Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (list.length - 1))
    setSel(Math.max(0, Math.min(last, i)))
  }

  return (
    <div className="rating-chart">
      <div className="row between small">
        <span>
          <b>{g.myRating}</b> <span className="muted">· {formatDate(g.endTime)} · {RESULT[g.result]} vs {g.opponent}</span>
        </span>
        <span className="muted tiny">recorde {best}</span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Rating nas Rápidas: de ${ratings[0]} para ${ratings[last]} em ${list.length} partidas; meta ${goal}`}
        onPointerDown={pick}
        onPointerMove={(e) => e.buttons && pick(e)}
        onPointerLeave={() => setSel(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={PAD.l - 5} y={y(t)} className="chart-axis" textAnchor="end" dominantBaseline="middle">
              {t}
            </text>
          </g>
        ))}
        <line x1={PAD.l} x2={W - PAD.r} y1={y(goal)} y2={y(goal)} className="chart-goal" />
        <text x={W - PAD.r} y={y(goal) - 4} className="chart-axis" textAnchor="end">
          Meta {goal}
        </text>
        <path d={path} className="chart-line" />
        <line x1={x(shown)} x2={x(shown)} y1={PAD.t} y2={H - PAD.b} className="chart-cross" />
        <circle cx={x(shown)} cy={y(g.myRating)} r={4.5} className="chart-dot" />
        <text x={PAD.l} y={H - 3} className="chart-axis">
          {formatDate(list[0].endTime)}
        </text>
        <text x={W - PAD.r} y={H - 3} className="chart-axis" textAnchor="end">
          {formatDate(list[last].endTime)}
        </text>
      </svg>
    </div>
  )
}

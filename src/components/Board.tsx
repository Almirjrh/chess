import { useEffect, useRef, useState } from 'react'
import { Chessground } from 'chessground'
import type { Api } from 'chessground/api'
import type { Config } from 'chessground/config'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import type { Chess } from 'chess.js'
import { isPromotion, legalDests, turnColor, type Color } from '../lib/chess'
import { useSettings } from '../lib/settings'

interface Props {
  chess: Chess
  /** Muda sempre que a posição muda, para forçar a sincronização */
  fen: string
  orientation: Color
  /** Lado que o usuário pode mover; null = só visualização */
  movableColor: Color | 'both' | null
  lastMove?: [string, string]
  shapes?: DrawShape[]
  onMove?: (uci: string) => void
}

const PROMO_PIECES = [
  { role: 'q', name: 'queen' },
  { role: 'r', name: 'rook' },
  { role: 'b', name: 'bishop' },
  { role: 'n', name: 'knight' },
]

export function Board({ chess, fen, orientation, movableColor, lastMove, shapes, onMove }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const cg = useRef<Api | null>(null)
  const onMoveRef = useRef(onMove)
  const [promo, setPromo] = useState<{ from: string; to: string; color: Color } | null>(null)
  const settings = useSettings()
  onMoveRef.current = onMove

  // Cria o tabuleiro uma vez
  useEffect(() => {
    if (!el.current) return
    cg.current = Chessground(el.current, {
      animation: { enabled: true, duration: 180 },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false },
      draggable: { showGhost: true },
      drawable: { enabled: true, visible: true },
    })
    const ro = new ResizeObserver(() => cg.current?.redrawAll())
    ro.observe(el.current)
    return () => {
      ro.disconnect()
      cg.current?.destroy()
      cg.current = null
    }
  }, [])

  // Sincroniza estado a cada mudança de posição
  useEffect(() => {
    const api = cg.current
    if (!api) return
    const color = turnColor(chess)
    const canMove = movableColor === 'both' || movableColor === color
    const config: Config = {
      fen,
      orientation,
      turnColor: color,
      check: chess.inCheck() ? color : false,
      lastMove: lastMove as Key[] | undefined,
      coordinates: settings.coordinates,
      movable: {
        free: false,
        color: canMove ? color : undefined,
        dests: canMove ? legalDests(chess) : new Map(),
        showDests: true,
        events: {
          after: (from, to) => {
            if (isPromotion(chess, from, to)) {
              setPromo({ from, to, color })
            } else {
              onMoveRef.current?.(from + to)
            }
          },
        },
      },
    }
    api.set(config)
    api.setAutoShapes(shapes ?? [])
  }, [chess, fen, orientation, movableColor, lastMove, shapes, settings.coordinates])

  const choosePromotion = (role: string | null) => {
    const p = promo
    setPromo(null)
    if (!p) return
    if (role) onMoveRef.current?.(p.from + p.to + role)
    else cg.current?.set({ fen }) // cancelou: desfaz o lance visual
  }

  return (
    <div className="board-wrap">
      <div ref={el} className="board" />
      {promo && (
        <div className="promo-overlay" onClick={() => choosePromotion(null)}>
          <div className="promo-box" onClick={(e) => e.stopPropagation()}>
            {PROMO_PIECES.map((p) => (
              <button key={p.role} className="promo-piece" onClick={() => choosePromotion(p.role)}>
                {/* <piece> é o elemento estilizado pelo tema de peças do Chessground */}
                <span
                  className="cg-wrap promo-icon"
                  dangerouslySetInnerHTML={{ __html: `<piece class="${promo.color} ${p.name}"></piece>` }}
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

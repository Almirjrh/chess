import { useEffect, useRef, useState } from 'react'
import { Chessground } from 'chessground'
import type { Api } from 'chessground/api'
import type { Config } from 'chessground/config'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import type { Chess } from 'chess.js'
import { isPromotion, legalDests, turnColor, type Color } from '../lib/chess'
import { useSettings } from '../lib/settings'
import type { DrawState } from './DrawTools'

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
  /** Toque numa casa (com ou sem peça), para exercícios de marcar peças */
  onSelect?: (square: string) => void
  /** Modo de desenho de setas pelo toque */
  draw?: DrawState
}

const PROMO_PIECES = [
  { role: 'q', name: 'queen' },
  { role: 'r', name: 'rook' },
  { role: 'b', name: 'bishop' },
  { role: 'n', name: 'knight' },
]

export function Board({ chess, fen, orientation, movableColor, lastMove, shapes, onMove, onSelect, draw }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const cg = useRef<Api | null>(null)
  const onMoveRef = useRef(onMove)
  const onSelectRef = useRef(onSelect)
  const [promo, setPromo] = useState<{ from: string; to: string; color: Color } | null>(null)
  const settings = useSettings()
  const prevFen = useRef(fen)
  // Desenho em andamento: casa inicial, última casa sob o dedo e o que já estava desenhado
  const stroke = useRef<{ from: Key; to: Key; base: DrawShape[] } | null>(null)
  onMoveRef.current = onMove
  onSelectRef.current = onSelect

  // Cria o tabuleiro uma vez
  useEffect(() => {
    if (!el.current) return
    cg.current = Chessground(el.current, {
      animation: { enabled: true, duration: 180 },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false },
      draggable: { showGhost: true },
      drawable: { enabled: true, visible: true, eraseOnClick: false },
      events: { select: (key) => onSelectRef.current?.(key) },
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
    // Setas desenhadas valem para a posição atual; somem quando ela muda
    if (prevFen.current !== fen) {
      prevFen.current = fen
      api.setShapes([])
    }
  }, [chess, fen, orientation, movableColor, lastMove, shapes, settings.coordinates])

  useEffect(() => {
    if (draw?.clear) cg.current?.setShapes([])
  }, [draw?.clear])

  const brush = draw?.brush ?? 'green'
  const shapeOf = (from: Key, to: Key): DrawShape => (from === to ? { orig: from, brush } : { orig: from, dest: to, brush })
  const keyAt = (e: React.PointerEvent) => cg.current?.getKeyAtDomPos([e.clientX, e.clientY])

  const onDrawDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const api = cg.current
    const key = keyAt(e)
    if (!api || !key) return
    e.currentTarget.setPointerCapture(e.pointerId)
    stroke.current = { from: key, to: key, base: [...api.state.drawable.shapes] }
    api.setShapes([...stroke.current.base, shapeOf(key, key)])
  }

  const onDrawMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = stroke.current
    const key = keyAt(e)
    if (!s || !key || key === s.to) return
    s.to = key
    cg.current?.setShapes([...s.base, shapeOf(s.from, s.to)])
  }

  const onDrawUp = () => {
    const s = stroke.current
    stroke.current = null
    if (!s) return
    // Desenhar de novo a mesma seta/círculo na mesma cor apaga; em outra cor, troca a cor
    const shape = shapeOf(s.from, s.to)
    const same = s.base.find((x) => x.orig === shape.orig && x.dest === shape.dest)
    const rest = s.base.filter((x) => x !== same)
    cg.current?.setShapes(same?.brush === shape.brush ? rest : [...rest, shape])
  }

  const onDrawCancel = () => {
    if (stroke.current) cg.current?.setShapes(stroke.current.base)
    stroke.current = null
  }

  const choosePromotion = (role: string | null) => {
    const p = promo
    setPromo(null)
    if (!p) return
    if (role) onMoveRef.current?.(p.from + p.to + role)
    else cg.current?.set({ fen }) // cancelou: desfaz o lance visual
  }

  // O Chessground guarda a posição do tabuleiro na tela; se algo acima aparece depois (ex.: faixa do plano),
  // o tabuleiro desce e os toques cairiam na casa errada. Recalcula a cada toque.
  const refreshBounds = () => cg.current?.state.dom.bounds.clear()

  return (
    <div className={`board-wrap ${draw?.active ? 'drawing' : ''}`} onPointerDownCapture={refreshBounds}>
      <div ref={el} className="board" />
      {draw?.active && (
        <div
          className="draw-overlay"
          onPointerDown={onDrawDown}
          onPointerMove={onDrawMove}
          onPointerUp={onDrawUp}
          onPointerCancel={onDrawCancel}
        />
      )}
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

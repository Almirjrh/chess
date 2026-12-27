import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import { Board } from '../components/Board'
import { EvalBar } from '../components/EvalBar'
import { EvalGraph } from '../components/EvalGraph'
import { DrawButton, DrawTools, useDrawing } from '../components/DrawTools'
import { db, type Game, type MoveClass } from '../lib/db'
import { formatDate, formatTimeControl, isMyPly } from '../lib/games'
import { prioritize, useGamesStatus } from '../lib/analyzer'
import { CLASS_INFO, CLASS_ORDER, whiteWin } from '../lib/review'
import { formatEval } from '../lib/engine'
import { formatLine, parseUci, pvToSan, toPortuguese } from '../lib/chess'
import { sound } from '../lib/sound'
import { navigate } from '../lib/router'

interface Props {
  id: string
  /** Abre já na posição antes deste lance (vindo de um exercício) */
  initialPly?: number
}

/** Classes que merecem atenção (pontos no gráfico, botão "próximo erro"). */
const ERRORS: MoveClass[] = ['mistake', 'blunder', 'miss']
/** Classes em que mostramos a seta do melhor lance. */
const SHOW_BEST: MoveClass[] = ['good', 'inaccuracy', 'mistake', 'blunder', 'miss']

function formatClock(s: number) {
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${String(sec).padStart(2, '0')}`
}

/** Selo com o símbolo da classificação no canto da casa de destino. */
function badge(cls: MoveClass): string {
  const { color, symbol } = CLASS_INFO[cls]
  const text = symbol.length > 2 ? symbol.slice(0, 2) : symbol
  // Coordenadas de 0 a 100 dentro da casa (0,0 = canto superior esquerdo)
  return `<circle cx="84" cy="16" r="16" fill="${color}" stroke="#fff" stroke-width="3"/>
    <text x="84" y="16" text-anchor="middle" dominant-baseline="central" font-size="${text.length > 1 ? 15 : 19}"
      font-weight="700" fill="#fff" font-family="sans-serif">${text}</text>`
}

export function GameReviewPage({ id, initialPly }: Props) {
  const status = useGamesStatus()
  const [game, setGame] = useState<Game | null | undefined>(undefined)
  const [idx, setIdx] = useState(initialPly ?? 0)
  const drawing = useDrawing()
  const moveListRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    db.games.get(id).then((g) => setGame(g ?? null))
  }, [id, status.version])

  // Partida ainda na fila: passa na frente das outras
  useEffect(() => {
    if (game && !game.analysis) prioritize(game.id)
  }, [game])

  const fens = useMemo(() => {
    if (!game) return []
    const c = new Chess(game.initialFen)
    return [c.fen(), ...game.moves.map((u) => (c.move(parseUci(u)), c.fen()))]
  }, [game])

  const last = fens.length - 1
  const go = (i: number) => {
    const next = Math.max(0, Math.min(last, i))
    if (next === idx + 1 && game) {
      if (game.sans[idx].includes('x')) sound.capture()
      else sound.move()
    }
    setIdx(next)
  }

  // Setas do teclado no PC
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') go(idx - 1)
      else if (e.key === 'ArrowRight') go(idx + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    moveListRef.current?.querySelector('.current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [idx])

  const boardChess = useMemo(() => new Chess(fens[idx]), [fens, idx])
  const a = game?.analysis
  const ply = idx - 1 // lance que levou à posição atual
  const cls = a && ply >= 0 ? a.classes[ply] : undefined

  const shapes = useMemo<DrawShape[]>(() => {
    if (!game || ply < 0) return []
    const out: DrawShape[] = []
    const { from, to } = parseUci(game.moves[ply])
    if (cls) out.push({ orig: to as Key, customSvg: { html: badge(cls) } })
    const best = a?.evals[ply].best
    if (cls && best && SHOW_BEST.includes(cls)) {
      const b = parseUci(best)
      if (b.from !== from || b.to !== to) out.push({ orig: b.from as Key, dest: b.to as Key, brush: 'green' })
    }
    return out
  }, [game, a, ply, cls])

  if (game === undefined) return <div className="page muted">Carregando…</div>
  if (game === null) {
    return (
      <div className="page">
        <div className="card center">
          <h2>Partida não encontrada</h2>
          <button className="btn primary" onClick={() => navigate('/partidas')}>
            Voltar
          </button>
        </div>
      </div>
    )
  }

  const mine = (p: number) => isMyPly(game, p)
  const nextError = a ? a.classes.findIndex((c, p) => p > ply && mine(p) && ERRORS.includes(c)) : -1
  const prevError = a ? a.classes.findLastIndex((c, p) => p < ply && mine(p) && ERRORS.includes(c)) : -1
  const evalNow = a?.evals[idx]
  const lineNow = evalNow ? { ...evalNow, multipv: 1, pv: [] } : undefined

  // Relógio: tempo que sobrou e quanto foi gasto neste lance
  const inc = Number(game.timeControl.split('+')[1] ?? 0)
  const clock = ply >= 0 ? game.clocks[ply] : undefined
  const prevOwn = ply >= 2 ? game.clocks[ply - 2] : Number(game.timeControl.split('+')[0])
  const spent = clock !== undefined && prevOwn !== undefined ? Math.max(0, prevOwn - clock + inc) : undefined

  const counts = (side: 'me' | 'opp') => {
    const out: Partial<Record<MoveClass, number>> = {}
    a?.classes.forEach((c, p) => {
      if (mine(p) === (side === 'me')) out[c] = (out[c] ?? 0) + 1
    })
    return out
  }
  const myCounts = counts('me')
  const oppCounts = counts('opp')
  const oppColor = game.myColor === 'white' ? 'black' : 'white'
  const analyzingThis = status.gameId === game.id

  return (
    <div className="page review-page">
      <div className="puzzle-header">
        <button className="btn ghost small" onClick={() => navigate('/partidas')}>
          ←
        </button>
        <div>
          <div className="puzzle-title">
            vs {game.opponent} <span className="muted small">({game.oppRating})</span>
          </div>
          <div className="muted small">
            {game.termination} · {formatDate(game.endTime)} · {formatTimeControl(game.timeControl)}
          </div>
        </div>
      </div>

      <div className="board-row">
        <EvalBar line={lineNow} orientation={game.myColor} hidden={!a} />
        <Board
          chess={boardChess}
          fen={fens[idx]}
          orientation={game.myColor}
          movableColor={null}
          lastMove={ply >= 0 ? [game.moves[ply].slice(0, 2), game.moves[ply].slice(2, 4)] : undefined}
          shapes={shapes}
          draw={drawing.draw}
        />
      </div>
      <DrawTools {...drawing} />

      {a ? (
        <EvalGraph
          evals={a.evals}
          classes={a.classes}
          marked={(p) => mine(p) && ERRORS.includes(a.classes[p])}
          current={idx}
          orientation={game.myColor}
          onSelect={setIdx}
        />
      ) : (
        <div className="card small">
          {analyzingThis ? (
            <>
              <div className="progress small-bar">
                <div className="progress-fill alt" style={{ width: `${(status.ply / Math.max(1, status.total)) * 100}%` }} />
              </div>
              <span className="muted">
                {status.deep ? 'Conferindo seus erros com mais profundidade…' : `Stockfish analisando… lance ${Math.ceil(status.ply / 2)} de ${Math.ceil(status.total / 2)}`}
              </span>
            </>
          ) : (
            <span className="muted">Na fila para análise… (começa em instantes)</span>
          )}
        </div>
      )}

      <div className="move-info card">
        {ply < 0 ? (
          <span className="muted">
            {game.opening ? `Abertura: ${game.opening}` : 'Posição inicial'}. Use ▶ ou toque nos lances.
          </span>
        ) : (
          <>
            <div className="row between">
              <span>
                <b>{formatLine(fens[ply], [game.sans[ply]])}</b>{' '}
                {cls && (
                  <span className="cls-tag" style={{ background: CLASS_INFO[cls].color }}>
                    {CLASS_INFO[cls].symbol} {CLASS_INFO[cls].name}
                  </span>
                )}
              </span>
              {evalNow && <span className={`eval-chip ${whiteWin(evalNow) >= 50 ? 'w' : 'b'}`}>{formatEval(evalNow)}</span>}
            </div>
            {a && cls && SHOW_BEST.includes(cls) && a.evals[ply].best && (
              <div className="small">
                Melhor era <b>{formatLine(fens[ply], pvToSan(fens[ply], [a.evals[ply].best!], 1))}</b>{' '}
                <span className="muted">({formatEval(a.evals[ply])})</span>
                {a.evals[ply].pv && a.evals[ply].pv!.length > 1 && (
                  <div className="muted small">Linha: {formatLine(fens[ply], pvToSan(fens[ply], a.evals[ply].pv!, 6))}</div>
                )}
              </div>
            )}
            {clock !== undefined && (
              <div className="muted small">
                ⏱ {mine(ply) ? 'Você' : 'Adversário'} ficou com {formatClock(clock)}
                {spent !== undefined && ` · pensou ${formatClock(spent)}`}
              </div>
            )}
          </>
        )}
      </div>

      <div className="nav-controls">
        <button className="btn" onClick={() => go(0)} disabled={idx === 0}>
          ⏮
        </button>
        <button className="btn" onClick={() => go(idx - 1)} disabled={idx === 0}>
          ◀
        </button>
        <button className="btn" onClick={() => go(idx + 1)} disabled={idx === last}>
          ▶
        </button>
        <button className="btn" onClick={() => go(last)} disabled={idx === last}>
          ⏭
        </button>
        <button
          className="btn"
          onClick={() => navigate(`/analise?fen=${encodeURIComponent(fens[idx])}&o=${game.myColor}`)}
          title="Analisar esta posição"
        >
          🔍
        </button>
        <DrawButton {...drawing} />
      </div>

      {a && (
        <div className="row gap error-nav">
          <button className="btn small" onClick={() => setIdx(prevError + 1)} disabled={prevError < 0}>
            ⏪ Erro anterior
          </button>
          <button className="btn small primary" onClick={() => setIdx(nextError + 1)} disabled={nextError < 0}>
            Próximo erro ⏩
          </button>
        </div>
      )}

      <div className="move-list" ref={moveListRef}>
        {game.sans.map((san, p) => {
          const c = a?.classes[p]
          const notable = c && c !== 'best' && c !== 'excellent' && c !== 'good' && c !== 'book'
          return (
            <button key={p} className={`move ${p + 1 === idx ? 'current' : ''}`} onClick={() => setIdx(p + 1)}>
              {fens[p].split(' ')[1] === 'w' && <span className="muted">{fens[p].split(' ')[5]}.</span>}
              {toPortuguese(san)}
              {notable && (
                <span className="move-cls" style={{ color: CLASS_INFO[c].color }}>
                  {CLASS_INFO[c].symbol}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {a && (
        <section className="card summary-card">
          <div className="summary-head">
            <span />
            <span>Você</span>
            <span>{game.opponent}</span>
          </div>
          <div className="summary-row accuracy">
            <span>Precisão</span>
            <b>{a.accuracy[game.myColor].toFixed(1)}</b>
            <b>{a.accuracy[oppColor].toFixed(1)}</b>
          </div>
          {CLASS_ORDER.map((c) => (
            <div key={c} className="summary-row">
              <span>
                <span className="cls-sym" style={{ color: CLASS_INFO[c].color }}>
                  {CLASS_INFO[c].symbol}
                </span>{' '}
                {CLASS_INFO[c].name}
              </span>
              <span>{myCounts[c] ?? 0}</span>
              <span>{oppCounts[c] ?? 0}</span>
            </div>
          ))}
          {game.chesscomAccuracy && (
            <div className="muted tiny">
              Precisão no chess.com: você {game.chesscomAccuracy[game.myColor].toFixed(1)} · adversário{' '}
              {game.chesscomAccuracy[oppColor].toFixed(1)} (o cálculo deles é um pouco diferente)
            </div>
          )}
        </section>
      )}

      <a className="muted small center external" href={game.url} target="_blank" rel="noreferrer">
        Abrir no chess.com ↗
      </a>
    </div>
  )
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import { Board } from '../components/Board'
import { DrawButton, DrawTools, useDrawing } from '../components/DrawTools'
import { PlanBanner } from '../components/PlanBanner'
import { engine } from '../lib/engine'
import { formatLine, parseUci, playUci, pvToSan, toPortuguese } from '../lib/chess'
import { db } from '../lib/db'
import { answerReview, dueReviews, getPlayerRating, scheduleReview } from '../lib/puzzles'
import { getMistake, KIND_INFO, PHASE_NAME, sameMove, type GameMistake } from '../lib/mistakes'
import { CLASS_INFO, whiteWin } from '../lib/review'
import { formatDate } from '../lib/games'
import { themeName } from '../lib/themes'
import { sound } from '../lib/sound'
import { navigate } from '../lib/router'

type Status = 'loading' | 'empty' | 'playing' | 'checking' | 'wrong' | 'solved' | 'failed'

const MAX_TRIES = 3

function formatClock(s: number) {
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}

interface Props {
  /** Um erro específico (vindo do painel); sem ele, segue a fila de revisão */
  mistakeKey?: string
}

export function MistakeTrainPage({ mistakeKey }: Props) {
  const [m, setM] = useState<GameMistake | null>(null)
  const [reviewKey, setReviewKey] = useState<string | null>(null)
  const [left, setLeft] = useState(0)
  const [chess, setChess] = useState(() => new Chess())
  const [lastMove, setLastMove] = useState<[string, string]>()
  const [status, setStatus] = useState<Status>('loading')
  const [tries, setTries] = useState(0)
  const [hint, setHint] = useState(0)
  const [msg, setMsg] = useState('')
  const recorded = useRef(false)
  const token = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  const drawing = useDrawing()

  const load = useCallback(async () => {
    const t = ++token.current
    clearTimeout(timer.current)
    engine.stop()
    setStatus('loading')
    setTries(0)
    setHint(0)
    setMsg('')
    recorded.current = false
    let found: GameMistake | null = null
    let rk: string | null = null
    if (mistakeKey) {
      found = await getMistake(mistakeKey)
      rk = (await db.reviews.get(`game:${mistakeKey}`)) ? `game:${mistakeKey}` : null
    } else {
      const due = (await dueReviews('game')).sort((a, b) => a.due - b.due)
      setLeft(due.length)
      for (const r of due) {
        found = await getMistake(r.refId)
        if (found) {
          rk = r.key
          break
        }
        await db.reviews.delete(r.key) // a partida foi reanalisada e o lance deixou de ser erro
      }
    }
    if (t !== token.current) return
    if (!found) {
      setStatus('empty')
      return
    }
    setM(found)
    setReviewKey(rk)
    setChess(new Chess(found.fen))
    setLastMove(found.lastMove)
    setStatus('playing')
  }, [mistakeKey])

  useEffect(() => {
    void load()
    return () => {
      clearTimeout(timer.current)
      engine.stop()
    }
  }, [load])

  /** Registra o resultado uma vez: só conta como acerto sem erro e sem dica. */
  const record = useCallback(
    async (clean: boolean) => {
      if (recorded.current || !m) return
      recorded.current = true
      if (reviewKey) await answerReview(reviewKey, clean)
      else if (!clean) await scheduleReview('game', m.key)
      await db.attempts.add({
        puzzleId: `game:${m.key}`,
        date: Date.now(),
        success: clean,
        mode: 'review',
        puzzleRating: 0,
        ratingAfter: (await getPlayerRating()).rating,
        themes: [m.kind],
      })
    },
    [m, reviewKey],
  )

  const showSolution = useCallback(() => {
    if (!m) return
    void record(false)
    setChess(new Chess(m.fen))
    setLastMove(m.lastMove)
    setStatus('failed')
    setMsg(`📖 O melhor lance era ${m.bestSan}.`)
  }, [m, record])

  const onMove = async (uci: string) => {
    if (!m || (status !== 'playing' && status !== 'wrong')) return
    const t = token.current
    const c = new Chess(m.fen)
    const mv = playUci(c, uci)
    if (!mv) return
    setChess(c)
    setLastMove([mv.from, mv.to])
    if (mv.captured) sound.capture()
    else sound.move()

    let ok = sameMove(uci, m.best) || c.isCheckmate()
    let alternative = false
    if (!ok && !sameMove(uci, m.played)) {
      // Outro lance pode ser tão bom quanto: o Stockfish confere (até 3% de chance de vitória pior)
      setStatus('checking')
      const r = await engine.analyze(c.fen(), { depth: 12 })
      if (t !== token.current) return
      const line = r.lines[0]
      if (line) {
        const pov = (w: number) => (m.color === 'white' ? w : 100 - w)
        ok = pov(whiteWin(m.bestEval)) - pov(whiteWin(line)) <= 3
        alternative = ok
      }
    }

    if (ok) {
      sound.success()
      const clean = tries === 0 && hint === 0
      void record(clean)
      setStatus('solved')
      setMsg(
        alternative
          ? `✅ ${toPortuguese(mv.san)} também serve! O lance da análise era ${m.bestSan}.`
          : clean
            ? '✅ Isso! Agora você achou.'
            : '✅ Achou! Como teve erro ou dica, ele volta na revisão.',
      )
      return
    }

    sound.error()
    const n = tries + 1
    setTries(n)
    void record(false)
    if (n >= MAX_TRIES) {
      timer.current = window.setTimeout(showSolution, 700)
      return
    }
    setStatus('wrong')
    setMsg(sameMove(uci, m.played) ? `❌ Esse foi o lance da partida 😉 (${n}/${MAX_TRIES})` : `❌ Não é esse (${n}/${MAX_TRIES}). Tente de novo.`)
    timer.current = window.setTimeout(() => {
      setChess(new Chess(m.fen))
      setLastMove(m.lastMove)
    }, 700)
  }

  const shapes = useMemo<DrawShape[]>(() => {
    if (!m) return []
    const best = parseUci(m.best)
    const played = parseUci(m.played)
    if (status === 'solved' || status === 'failed') {
      return [
        { orig: played.from as Key, dest: played.to as Key, brush: 'red' },
        { orig: best.from as Key, dest: best.to as Key, brush: 'green' },
      ]
    }
    return hint >= 2 ? [{ orig: best.from as Key, brush: 'green' }] : []
  }, [m, status, hint])

  if (status === 'empty') {
    return (
      <div className="page">
        <div className="card center">
          <h2>🎉 Nenhum erro pendente</h2>
          <p className="muted">Os erros das suas partidas aparecem aqui depois que o Stockfish analisa cada uma.</p>
          <button className="btn primary" onClick={() => navigate('/erros')}>
            Ver meus erros
          </button>
        </div>
      </div>
    )
  }

  const finished = status === 'solved' || status === 'failed'
  const info = m ? KIND_INFO[m.kind] : null
  const sideText = m?.color === 'white' ? 'brancas' : 'pretas'

  return (
    <div className="page puzzle-page">
      <div className="puzzle-header">
        <button className="btn ghost small" onClick={() => navigate(mistakeKey ? '/erros' : '/')}>
          ←
        </button>
        <div>
          <div className="puzzle-title">♟️ Erro da partida{!mistakeKey && left > 0 ? ` (${left} pendentes)` : ''}</div>
          {m && (
            <div className="muted small">
              vs {m.opponent} · {formatDate(m.endTime)} · lance {m.moveNo} · {PHASE_NAME[m.phase]}
              {m.clock !== null ? ` · ⏱ ${formatClock(m.clock)}` : ''}
            </div>
          )}
        </div>
      </div>

      {!mistakeKey && <PlanBanner kind="mistakes" />}

      <div className="board-row">
        <Board
          chess={chess}
          fen={chess.fen()}
          orientation={m?.color ?? 'white'}
          movableColor={status === 'playing' || status === 'wrong' ? (m?.color ?? null) : null}
          lastMove={lastMove}
          shapes={shapes}
          onMove={onMove}
          draw={drawing.draw}
        />
      </div>

      <DrawTools {...drawing} />

      <div className={`feedback ${status === 'checking' ? '' : status}`}>
        {status === 'loading' && 'Carregando…'}
        {status === 'checking' && 'Conferindo com o Stockfish…'}
        {m && status === 'playing' && (
          <span>
            <span className={`dot ${m.color}`} /> Na partida você jogou <b>{m.playedSan}</b> ({CLASS_INFO[m.cls].name.toLowerCase()}). Jogam as{' '}
            {sideText}: ache o melhor lance.
          </span>
        )}
        {(status === 'wrong' || finished) && msg}
      </div>

      {hint >= 1 && !finished && info && <div className="card small">💡 {info.hint}</div>}

      {finished && m && info && (
        <div className="card">
          <b>
            {info.icon} {info.name}
          </b>
          <div>{m.explanation}</div>
          <div className="muted small">Linha: {formatLine(m.fen, pvToSan(m.fen, m.line, 6))}</div>
          <div className="muted small">Seta vermelha: o lance da partida. Verde: o melhor.</div>
          <div className="row gap wrap">
            <button className="btn small" onClick={() => navigate(`/partida/${m.gameId}?ply=${m.ply}`)}>
              Ver na partida
            </button>
            {info.theme && (
              <button className="btn small" onClick={() => navigate(`/puzzle/${info.theme}`)}>
                Treinar: {themeName(info.theme)}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="actions">
        <DrawButton {...drawing} />
        {!finished && (
          <>
            <button
              className="btn"
              disabled={status !== 'playing' && status !== 'wrong'}
              onClick={() => {
                setHint((h) => Math.min(2, h + 1))
                void record(false)
              }}
            >
              💡 Dica {hint > 0 ? `(${hint}/2)` : ''}
            </button>
            <button className="btn" disabled={status !== 'playing' && status !== 'wrong'} onClick={showSolution}>
              Ver solução
            </button>
          </>
        )}
        {finished && (
          <button className="btn primary" onClick={() => (mistakeKey ? navigate('/erros') : void load())}>
            {mistakeKey ? 'Voltar aos erros' : 'Próximo →'}
          </button>
        )}
      </div>
    </div>
  )
}

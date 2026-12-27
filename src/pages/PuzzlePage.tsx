import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import { Board } from '../components/Board'
import { EvalBar } from '../components/EvalBar'
import { DrawButton, DrawTools, useDrawing } from '../components/DrawTools'
import { engine, type EngineLine } from '../lib/engine'
import { parseUci, playUci, turnColor, type Color } from '../lib/chess'
import { db, getKV, setKV } from '../lib/db'
import {
  answerReview,
  dueReviews,
  getPlayerRating,
  loadPuzzles,
  pickPuzzle,
  scheduleReview,
  updatePlayerRating,
  type Puzzle,
} from '../lib/puzzles'
import { sound } from '../lib/sound'
import { THEME_BY_KEY, themeName } from '../lib/themes'
import { navigate } from '../lib/router'

type Status = 'loading' | 'intro' | 'playing' | 'oops' | 'wrong' | 'solved' | 'failed' | 'empty'

interface Props {
  /** Tema do Lichess, 'mix' ou 'review' */
  mode: string
}

/** Exercício em andamento, salvo para continuar de onde parou ao sair e voltar. */
interface Session {
  puzzleId: string
  reviewKey: string | null
  step: number
  hintLevel: number
  clean: boolean
  recorded: boolean
  elapsed: number
}

/** Cronômetro que pode ser pausado (não conta com o app em segundo plano). */
class Stopwatch {
  private base = 0
  private since: number | null = null
  get ms() {
    return this.base + (this.since === null ? 0 : Date.now() - this.since)
  }
  start() {
    this.since ??= Date.now()
  }
  stop() {
    this.base = this.ms
    this.since = null
  }
  reset(ms = 0) {
    this.base = ms
    this.since = null
  }
}

function formatTime(ms: number) {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function PuzzlePage({ mode }: Props) {
  const isReview = mode === 'review'
  const theme = mode === 'mix' || isReview ? null : mode

  const [puzzle, setPuzzle] = useState<Puzzle | null>(null)
  const [reviewKey, setReviewKey] = useState<string | null>(null)
  const [reviewLeft, setReviewLeft] = useState(0)
  const chessRef = useRef(new Chess())
  const [fen, setFen] = useState(chessRef.current.fen())
  const [lastMove, setLastMove] = useState<[string, string]>()
  const [step, setStep] = useState(0) // índice do próximo lance esperado em puzzle.moves
  const [status, setStatus] = useState<Status>('loading')
  const [playerColor, setPlayerColor] = useState<Color>('white')
  const [hintLevel, setHintLevel] = useState(0)
  const [rating, setRating] = useState<{ before: number; after: number } | null>(null)
  const [evalLine, setEvalLine] = useState<EngineLine>()
  const timers = useRef<number[]>([])
  const recordedRef = useRef(false)
  const cleanRef = useRef(true) // sem erros e sem dicas
  const sessionKey = `puzzleSession:${mode}`
  const sessionRef = useRef<Session | null>(null)
  const watch = useRef(new Stopwatch())
  const [elapsed, setElapsed] = useState(0)
  const drawing = useDrawing()

  const persist = useCallback(() => {
    const s = sessionRef.current
    if (s) setKV(sessionKey, { ...s, elapsed: watch.current.ms })
  }, [sessionKey])

  const updateSession = useCallback(
    (patch: Partial<Session>) => {
      if (!sessionRef.current) return
      Object.assign(sessionRef.current, patch)
      persist()
    },
    [persist],
  )

  const endSession = useCallback(() => {
    sessionRef.current = null
    db.kv.delete(sessionKey)
  }, [sessionKey])

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms))
  }

  const sync = useCallback((move?: { from: string; to: string }) => {
    setFen(chessRef.current.fen())
    if (move) setLastMove([move.from, move.to])
  }, [])

  const applyMove = useCallback(
    (uci: string) => {
      const m = playUci(chessRef.current, uci)
      if (m) {
        if (m.captured) sound.capture()
        else sound.move()
        sync(m)
      }
      return m
    },
    [sync],
  )

  /** Carrega um exercício. Com `resume`, continua o que ficou pela metade neste modo. */
  const loadNext = useCallback(
    async (resume = false) => {
      timers.current.forEach(clearTimeout)
      timers.current = []
      engine.stop()
      setStatus('loading')
      setHintLevel(0)
      recordedRef.current = false
      cleanRef.current = true
      setRating(null)
      setEvalLine(undefined)
      setLastMove(undefined)
      watch.current.reset()
      setElapsed(0)

      const saved = resume ? await getKV<Session | null>(sessionKey, null) : null
      const { byId } = await loadPuzzles()
      let next = saved ? (byId.get(saved.puzzleId) ?? null) : null
      let reviewKey: string | null = null
      if (isReview) {
        const due = await dueReviews('lichess')
        setReviewLeft(due.length)
        // Revisão já respondida (com erro) sai da lista de pendentes, mas continua valendo
        if (next && !saved!.recorded && !due.some((r) => r.key === saved!.reviewKey)) next = null
        if (next) {
          reviewKey = saved!.reviewKey
        } else {
          const item = due.find((r) => r.source === 'lichess' && byId.has(r.refId))
          if (item) {
            next = byId.get(item.refId)!
            reviewKey = item.key
          }
        }
        setReviewKey(reviewKey)
      } else if (!next) {
        const { rating } = await getPlayerRating()
        next = await pickPuzzle(theme, rating)
      }
      const session = next && saved?.puzzleId === next.id ? saved : null
      if (!next) {
        endSession()
        setPuzzle(null)
        setStatus('empty')
        return
      }

      const chess = new Chess(next.fen)
      chessRef.current = chess
      setPuzzle(next)
      // O jogador joga com a cor oposta à de quem move na FEN (o 1º lance é do adversário)
      setPlayerColor(turnColor(chess) === 'white' ? 'black' : 'white')

      if (session) {
        // Continua de onde parou: refaz os lances já jogados
        let last = null
        for (const uci of next.moves.slice(0, session.step)) last = playUci(chess, uci)
        sessionRef.current = session
        cleanRef.current = session.clean
        recordedRef.current = session.recorded
        setHintLevel(session.hintLevel)
        setStep(session.step)
        watch.current.reset(session.elapsed)
        setElapsed(session.elapsed)
        sync(last ?? undefined)
        setStatus('playing')
        return
      }

      sessionRef.current = { puzzleId: next.id, reviewKey, step: 1, hintLevel: 0, clean: true, recorded: false, elapsed: 0 }
      setStep(1)
      sync()
      setStatus('intro')
      later(() => {
        applyMove(next.moves[0])
        setStatus('playing')
        persist()
      }, 700)
    },
    [isReview, theme, sync, applyMove, sessionKey, persist, endSession],
  )

  useEffect(() => {
    loadNext(true)
    return () => {
      timers.current.forEach(clearTimeout)
      engine.stop()
    }
  }, [loadNext])

  // Salva o exercício ao sair da tela
  useEffect(
    () => () => {
      watch.current.stop()
      persist()
    },
    [persist],
  )

  // Cronômetro: só corre enquanto é a vez do jogador e o app está na tela
  const running = status === 'playing' || status === 'wrong' || status === 'oops'
  useEffect(() => {
    const sw = watch.current
    if (!running) {
      sw.stop()
      setElapsed(sw.ms)
      return
    }
    const onVisibility = () => {
      if (document.hidden) {
        sw.stop()
        persist()
      } else {
        sw.start()
      }
    }
    if (!document.hidden) sw.start()
    document.addEventListener('visibilitychange', onVisibility)
    let ticks = 0
    const id = window.setInterval(() => {
      setElapsed(sw.ms)
      if (++ticks % 5 === 0) persist()
    }, 1000)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [running, persist])

  /** Registra o resultado uma única vez por exercício. */
  const record = useCallback(
    async (success: boolean) => {
      if (recordedRef.current || !puzzle) return
      recordedRef.current = true
      if (isReview && reviewKey) {
        await answerReview(reviewKey, success)
        const before = (await getPlayerRating()).rating
        await db.attempts.add({
          puzzleId: puzzle.id,
          date: Date.now(),
          success,
          mode: 'review',
          puzzleRating: puzzle.rating,
          ratingAfter: before,
          themes: puzzle.themes,
          timeMs: watch.current.ms,
        })
        return
      }
      const before = (await getPlayerRating()).rating
      const after = (await updatePlayerRating(puzzle.rating, success)).rating
      setRating({ before, after })
      await db.attempts.add({
        puzzleId: puzzle.id,
        date: Date.now(),
        success,
        mode: 'rated',
        puzzleRating: puzzle.rating,
        ratingAfter: after,
        themes: puzzle.themes,
        timeMs: watch.current.ms,
      })
      if (!success) await scheduleReview('lichess', puzzle.id)
    },
    [puzzle, isReview, reviewKey],
  )

  const finish = useCallback(
    (byUser: boolean) => {
      setStatus(byUser ? 'solved' : 'failed')
      endSession()
      // Avaliação final só aparece depois de terminar
      engine.analyze(chessRef.current.fen(), { depth: 16, onInfo: (lines) => setEvalLine(lines[0]) })
    },
    [endSession],
  )

  const onUserMove = useCallback(
    (uci: string) => {
      if (!puzzle || (status !== 'playing' && status !== 'wrong')) return
      const expected = puzzle.moves[step]
      const chess = chessRef.current
      const before = chess.fen()
      const move = applyMove(uci)
      if (!move) return

      // Aceita o lance esperado ou qualquer lance que dê xeque-mate
      // (promoção a Dama é implícita: "e7e8" e "e7e8q" valem o mesmo)
      const norm = (u: string) => (u.length === 5 && u[4] === 'q' ? u.slice(0, 4) : u)
      const correct = norm(uci) === norm(expected) || chess.isCheckmate()
      if (!correct) {
        sound.error()
        setStatus('oops')
        cleanRef.current = false
        record(false)
        updateSession({ clean: false, recorded: true })
        later(() => {
          chessRef.current = new Chess(before)
          const prev = puzzle.moves[step - 1]
          sync(prev ? parseUci(prev) : undefined)
          setStatus('wrong')
        }, 600)
        return
      }

      const nextStep = step + 1
      if (nextStep >= puzzle.moves.length || chess.isCheckmate()) {
        sound.success()
        record(cleanRef.current)
        finish(true)
        return
      }
      setStatus('playing')
      setHintLevel(0)
      later(() => {
        applyMove(puzzle.moves[nextStep])
        setStep(nextStep + 1)
        updateSession({ step: nextStep + 1, hintLevel: 0 })
      }, 450)
      setStep(nextStep)
    },
    [puzzle, status, step, applyMove, record, sync, finish, updateSession],
  )

  const showSolution = () => {
    if (!puzzle) return
    record(false)
    endSession()
    setStatus('failed')
    let i = step
    const playNext = () => {
      if (i >= puzzle.moves.length) {
        finish(false)
        return
      }
      applyMove(puzzle.moves[i])
      i++
      later(playNext, 700)
    }
    playNext()
  }

  const hint = () => {
    cleanRef.current = false
    const level = Math.min(hintLevel + 1, 2)
    setHintLevel(level)
    updateSession({ hintLevel: level, clean: false })
  }

  const shapes = useMemo<DrawShape[]>(() => {
    if (!puzzle || (status !== 'playing' && status !== 'wrong') || hintLevel === 0) return []
    const { from, to } = parseUci(puzzle.moves[step] ?? '')
    if (!from) return []
    return hintLevel === 1
      ? [{ orig: from as Key, brush: 'green' }]
      : [{ orig: from as Key, dest: to as Key, brush: 'green' }]
  }, [puzzle, status, step, hintLevel])

  const finished = status === 'solved' || status === 'failed'
  const themeInfo = theme ? THEME_BY_KEY[theme] : null
  const sideText = playerColor === 'white' ? 'brancas' : 'pretas'

  if (status === 'empty') {
    return (
      <div className="page">
        <div className="card center">
          {isReview ? (
            <>
              <h2>🎉 Nenhuma revisão pendente</h2>
              <p className="muted">Os exercícios que você errar voltam aqui nos dias seguintes.</p>
            </>
          ) : (
            <h2>Nenhum exercício encontrado</h2>
          )}
          <button className="btn primary" onClick={() => navigate('/taticas')}>
            Voltar às táticas
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="page puzzle-page">
      <div className="puzzle-header">
        <button className="btn ghost small" onClick={() => navigate('/taticas')}>
          ←
        </button>
        <div>
          <div className="puzzle-title">
            {isReview ? `🔁 Revisão (${reviewLeft} pendentes)` : themeInfo ? `${themeInfo.icon} ${themeInfo.name}` : '🎲 Mix'}
          </div>
          {themeInfo && !finished && <div className="muted small">{themeInfo.desc}</div>}
        </div>
        {status !== 'loading' && status !== 'intro' && (
          <span className={`timer ${finished ? 'muted' : ''}`}>⏱ {formatTime(elapsed)}</span>
        )}
      </div>

      <div className="board-row">
        <EvalBar line={evalLine} orientation={playerColor} hidden={!finished} />
        <Board
          chess={chessRef.current}
          fen={fen}
          orientation={playerColor}
          movableColor={status === 'playing' || status === 'wrong' ? playerColor : null}
          lastMove={lastMove}
          shapes={shapes}
          onMove={onUserMove}
          draw={drawing.draw}
        />
      </div>

      <DrawTools {...drawing} />

      <div className={`feedback ${status}`}>
        {status === 'loading' && <span>Carregando…</span>}
        {status === 'intro' && <span>Observe o lance do adversário…</span>}
        {status === 'playing' && (
          <span>
            <span className={`dot ${playerColor}`} /> Jogam as <b>{sideText}</b>: encontre o melhor lance
          </span>
        )}
        {status === 'wrong' && <span>❌ Não é esse. Tente de novo ou peça uma dica.</span>}
        {status === 'oops' && <span>❌ Não é esse…</span>}
        {status === 'solved' && <span>{cleanRef.current ? '✅ Correto!' : '✅ Resolvido! Como teve erro ou dica, ele voltará na revisão.'}</span>}
        {status === 'failed' && <span>📖 Solução mostrada. Esse exercício voltará na revisão.</span>}
      </div>

      {finished && puzzle && (
        <div className="card puzzle-result">
          <div className="row between">
            <span className="muted">Exercício</span>
            <span>{puzzle.rating}</span>
          </div>
          <div className="row between">
            <span className="muted">Tempo</span>
            <span>{formatTime(elapsed)}</span>
          </div>
          {rating && (
            <div className="row between">
              <span className="muted">Seu rating de táticas</span>
              <span>
                {rating.after}{' '}
                <span className={rating.after >= rating.before ? 'pos' : 'neg'}>
                  ({rating.after >= rating.before ? '+' : ''}
                  {rating.after - rating.before})
                </span>
              </span>
            </div>
          )}
          <div className="tags">
            {puzzle.themes.map((t) => (
              <span key={t} className="tag">
                {themeName(t)}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="actions">
        <DrawButton {...drawing} />
        {!finished && (
          <>
            <button className="btn" onClick={hint} disabled={status !== 'playing' && status !== 'wrong'}>
              💡 Dica {hintLevel > 0 ? `(${hintLevel}/2)` : ''}
            </button>
            <button className="btn" onClick={showSolution} disabled={status !== 'playing' && status !== 'wrong'}>
              Ver solução
            </button>
          </>
        )}
        {finished && (
          <>
            <button
              className="btn"
              onClick={() => navigate(`/analise?fen=${encodeURIComponent(chessRef.current.fen())}&o=${playerColor}`)}
            >
              🔍 Analisar
            </button>
            <button className="btn primary" onClick={() => loadNext()}>
              Próximo →
            </button>
          </>
        )}
      </div>
    </div>
  )
}

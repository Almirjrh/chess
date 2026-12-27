import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import { Board } from '../components/Board'
import { EvalBar } from '../components/EvalBar'
import { DrawButton, DrawTools, useDrawing } from '../components/DrawTools'
import { engine, winPercent, type EngineLine } from '../lib/engine'
import { parseUci, playUci, toPortuguese, turnColor, type Color } from '../lib/chess'
import { db, getKV, setKV } from '../lib/db'
import {
  answerReview,
  bookPuzzle,
  dueReviews,
  getPlayerRating,
  loadPuzzles,
  pickBookPuzzle,
  pickPuzzle,
  scheduleReview,
  updatePlayerRating,
  type Puzzle,
} from '../lib/puzzles'
import { PlanBanner } from '../components/PlanBanner'
import { LESSON_BY_ID, lessonPracticeCount } from '../lib/course'
import { BOOK_ENDGAME_BY_KEY } from '../lib/endgames'
import { sound } from '../lib/sound'
import { THEME_BY_KEY, themeName } from '../lib/themes'
import { navigate } from '../lib/router'

type Status = 'loading' | 'intro' | 'playing' | 'checking' | 'oops' | 'wrong' | 'solved' | 'failed' | 'empty'

interface Props {
  /** Tema do Lichess, 'mix', 'review' ou 'book:<tema>' (pacote dos livros primeiro) */
  mode: string
  /** Lição do Curso cujos exercícios estão sendo feitos */
  lessonId?: string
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

export function PuzzlePage({ mode, lessonId }: Props) {
  const isReview = mode === 'review'
  const isBook = mode.startsWith('book:')
  const theme = mode === 'mix' || isReview ? null : isBook ? mode.slice(5) : mode
  const lesson = lessonId ? LESSON_BY_ID[lessonId] : undefined
  const bookEndgame = theme ? BOOK_ENDGAME_BY_KEY[theme] : undefined
  const [lessonCount, setLessonCount] = useState(0)
  /** Lance alternativo aceito num exercício dos livros */
  const [altNote, setAltNote] = useState<string | null>(null)

  const [puzzle, setPuzzle] = useState<Puzzle | null>(null)
  const puzzleRef = useRef<Puzzle | null>(null)
  puzzleRef.current = puzzle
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
      setAltNote(null)
      setEvalLine(undefined)
      setLastMove(undefined)
      watch.current.reset()
      setElapsed(0)

      const saved = resume ? await getKV<Session | null>(sessionKey, null) : null
      const { byId } = await loadPuzzles()
      const find = async (id: string): Promise<Puzzle | null> => {
        if (!id.startsWith('book:')) return byId.get(id) ?? null
        const b = await db.bookItems.get(id.slice(5))
        return b ? bookPuzzle(b) : null
      }
      let next = saved ? await find(saved.puzzleId) : null
      let reviewKey: string | null = null
      if (isReview) {
        const due = [...(await dueReviews('lichess')), ...(await dueReviews('book'))]
        setReviewLeft(due.length)
        // Revisão já respondida (com erro) sai da lista de pendentes, mas continua valendo
        if (next && !saved!.recorded && !due.some((r) => r.key === saved!.reviewKey)) next = null
        if (next) {
          reviewKey = saved!.reviewKey
        } else {
          for (const item of due) {
            if (item.source === 'lichess' && byId.has(item.refId)) next = byId.get(item.refId)!
            else if (item.source === 'book') next = await find(`book:${item.refId}`)
            if (next) {
              reviewKey = item.key
              break
            }
          }
        }
        setReviewKey(reviewKey)
      } else if (!next) {
        if (isBook && theme) next = await pickBookPuzzle(theme, !!BOOK_ENDGAME_BY_KEY[theme])
        if (!next) {
          const { rating } = await getPlayerRating()
          // Testes mistos dos livros esgotados: segue com o Mix do Lichess
          next = await pickPuzzle(theme === 'livro' ? null : theme, rating)
        }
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
      // O jogador joga com a cor oposta à de quem move na FEN (o 1º lance é do adversário);
      // nos exercícios dos livros, quem move na FEN é o próprio jogador
      const own = turnColor(chess)
      setPlayerColor(next.userFirst ? own : own === 'white' ? 'black' : 'white')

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

      if (next.userFirst) {
        sessionRef.current = { puzzleId: next.id, reviewKey, step: 0, hintLevel: 0, clean: true, recorded: false, elapsed: 0 }
        setStep(0)
        sync()
        setStatus('playing')
        persist()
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
    [isReview, isBook, theme, sync, applyMove, sessionKey, persist, endSession],
  )

  useEffect(() => {
    if (lesson) lessonPracticeCount(lesson).then((c) => setLessonCount(c.done))
  }, [lesson])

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
      if (puzzle.source === 'book' && !(isReview && reviewKey)) {
        // Exercícios dos livros não mexem no rating; os errados entram na revisão
        await db.attempts.add({
          puzzleId: puzzle.id,
          date: Date.now(),
          success,
          mode: 'book',
          puzzleRating: 0,
          ratingAfter: (await getPlayerRating()).rating,
          themes: puzzle.themes,
          timeMs: watch.current.ms,
        })
        if (!success) await scheduleReview('book', puzzle.id.slice(5))
        if (lesson) setLessonCount((await lessonPracticeCount(lesson)).done)
        return
      }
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
      if (lesson) setLessonCount((await lessonPracticeCount(lesson)).done)
    },
    [puzzle, isReview, reviewKey, lesson],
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
      const reject = () => {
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
      }
      if (!correct && puzzle.source === 'book') {
        // Livros: um lance diferente do autor vale se o Stockfish o achar tão bom quanto (até 3% de chance de vitória)
        setStatus('checking')
        const current = puzzle
        void (async () => {
          const ref = new Chess(before)
          const authorMove = playUci(ref, expected)
          const mine = await engine.analyze(chess.fen(), { depth: 12 })
          const theirs = await engine.analyze(ref.fen(), { depth: 12 })
          if (current !== puzzleRef.current) return
          const pov = (l: EngineLine) => (playerColor === 'white' ? winPercent(l) : 100 - winPercent(l))
          if (mine.lines[0] && theirs.lines[0] && pov(theirs.lines[0]) - pov(mine.lines[0]) <= 3) {
            sound.success()
            setAltNote(`${toPortuguese(move.san)} também serve! O autor jogou ${toPortuguese(authorMove?.san ?? '')}.`)
            record(cleanRef.current)
            finish(true)
          } else reject()
        })()
        return
      }
      if (!correct) {
        reject()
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
    [puzzle, status, step, applyMove, record, sync, finish, updateSession, playerColor],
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
          <button className="btn primary" onClick={() => navigate(lessonId ? `/licao/${lessonId}` : '/')}>
            {lessonId ? 'Voltar à lição' : 'Voltar ao início'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="page puzzle-page">
      <div className="puzzle-header">
        <button
          className="btn ghost small"
          onClick={() => navigate(lessonId ? `/licao/${lessonId}` : bookEndgame ? '/finais' : '/taticas')}
        >
          ←
        </button>
        <div>
          <div className="puzzle-title">
            {isReview
              ? `🔁 Revisão (${reviewLeft} pendentes)`
              : themeInfo
                ? `${themeInfo.icon} ${themeInfo.name}`
                : bookEndgame
                  ? `${bookEndgame.icon} ${bookEndgame.name}`
                  : theme === 'livro'
                    ? '📚 Testes dos livros'
                    : '🎲 Mix'}
          </div>
          {themeInfo && !finished && <div className="muted small">{themeInfo.desc}</div>}
        </div>
        {status !== 'loading' && status !== 'intro' && (
          <span className={`timer ${finished ? 'muted' : ''}`}>⏱ {formatTime(elapsed)}</span>
        )}
      </div>

      {lesson ? (
        <button className={`plan-banner ${lessonCount >= lesson.practice.count ? 'done' : ''}`} onClick={() => navigate(`/licao/${lesson.id}`)}>
          <span>
            📘 Lição: {lesson.title}
          </span>
          <b>{lessonCount >= lesson.practice.count ? 'Concluir lição →' : `${lessonCount}/${lesson.practice.count}`}</b>
        </button>
      ) : (
        (isReview || (theme && !bookEndgame)) && <PlanBanner kind={isReview ? 'review' : 'tactics'} theme={theme ?? undefined} />
      )}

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
        {status === 'checking' && <span>Conferindo o seu lance com o Stockfish…</span>}
        {status === 'solved' && (
          <span>
            {altNote ? `✅ ${altNote}` : cleanRef.current ? '✅ Correto!' : '✅ Resolvido! Como teve erro ou dica, ele voltará na revisão.'}
          </span>
        )}
        {status === 'failed' && <span>📖 Solução mostrada. Esse exercício voltará na revisão.</span>}
      </div>

      {puzzle?.question && !finished && (
        <div className="card small">
          <b>📚 Pergunta do livro</b>
          <span>{puzzle.question}</span>
        </div>
      )}

      {finished && puzzle?.note && (
        <div className="card small">
          <b>📚 Comentário do autor</b>
          <span>{puzzle.note}</span>
        </div>
      )}

      {finished && puzzle && (
        <div className="card puzzle-result">
          <div className="row between">
            <span className="muted">Exercício</span>
            <span>{puzzle.source === 'book' ? `📚 ${puzzle.ref}` : puzzle.rating}</span>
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
                {BOOK_ENDGAME_BY_KEY[t]?.name ?? (t === 'livro' ? 'Testes dos livros' : themeName(t))}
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
            {lesson && lessonCount >= lesson.practice.count ? (
              <button className="btn primary" onClick={() => navigate(`/licao/${lesson.id}`)}>
                Concluir lição ✓
              </button>
            ) : (
              <button className="btn primary" onClick={() => loadNext()}>
                Próximo →
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

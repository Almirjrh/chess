import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import { Board } from '../components/Board'
import { PlanBanner } from '../components/PlanBanner'
import { engine, winPercent } from '../lib/engine'
import { parseUci, playUci, turnColor, type Color } from '../lib/chess'
import { fromFen, prepareKpk, scoredMoves } from '../lib/kpk'
import {
  COURSE_ORDER,
  LESSON_BY_ID,
  lessonPracticeCount,
  lessonPracticeStart,
  lessonsDone,
  markLessonDone,
  type GuidedStep,
  type Lesson,
} from '../lib/course'
import { ENDGAME_BY_KEY } from '../lib/endgames'
import { themeName } from '../lib/themes'
import { db, getKV } from '../lib/db'
import { sound } from '../lib/sound'
import { navigate } from '../lib/router'

type Phase = 'theory' | 'example' | 'practice'
type ExStatus = 'loading' | 'playing' | 'checking' | 'wrong' | 'stepDone' | 'done'

const norm = (u: string) => (u.length === 5 && u[4] === 'q' ? u.slice(0, 4) : u)

/** Lances da tabela de Rei e peão (só peão branco nos exemplos). */
function kpkList(fen: string) {
  const p = fromFen(fen)
  return p && !p.flip ? scoredMoves(p) : []
}

function GuidedBoard({ lesson, onDone }: { lesson: Lesson; onDone: () => void }) {
  const ex = lesson.example
  const chessRef = useRef(new Chess(ex.fen))
  const [fen, setFen] = useState(ex.fen)
  const [lastMove, setLastMove] = useState<[string, string]>()
  const [stepIdx, setStepIdx] = useState(0)
  const [status, setStatus] = useState<ExStatus>('loading')
  const [tries, setTries] = useState(0)
  const [notes, setNotes] = useState<string[]>([])
  const [color, setColor] = useState<Color>('white')
  const token = useRef(0)
  const step: GuidedStep | undefined = ex.steps[stepIdx]
  const usesKpk = ex.steps.some((s) => s.check === 'kpk')

  const show = useCallback((c: Chess, mv?: { from: string; to: string }) => {
    chessRef.current = c
    setFen(c.fen())
    setLastMove(mv ? [mv.from, mv.to] : undefined)
  }, [])

  useEffect(() => {
    const t = ++token.current
    const c = new Chess(ex.fen)
    ;(async () => {
      if (usesKpk) await prepareKpk()
      if (t !== token.current) return
      if (ex.setup) {
        show(new Chess(ex.fen))
        setColor(turnColor(c) === 'white' ? 'black' : 'white')
        await new Promise((r) => setTimeout(r, 700))
        if (t !== token.current) return
        const mv = playUci(c, ex.setup)
        sound.move()
        show(c, mv ?? undefined)
      } else {
        setColor(turnColor(c))
        show(c)
      }
      setStatus('playing')
    })()
    return () => {
      token.current++
      engine.stop()
    }
  }, [ex, show, usesKpk])

  /** Resposta do adversário depois de um acerto. */
  const opponentReply = async (c: Chess, s: GuidedStep): Promise<string | null> => {
    if (s.reply) return s.reply
    if (s.check === 'kpk') {
      const list = kpkList(c.fen())
      if (!list.length) return null
      if (turnColor(c) === 'black') {
        const max = Math.max(...list.map((m) => m.dtc))
        return list.find((m) => m.dtc === max)?.uci ?? null
      }
      return list.find((m) => m.result === 'draw' && m.uci.length === 4)?.uci ?? list[0].uci
    }
    return null
  }

  const onMove = async (uci: string) => {
    if (!step || (status !== 'playing' && status !== 'wrong')) return
    const t = token.current
    const before = chessRef.current.fen()
    const prev = lastMove
    const c = new Chess(before)
    const mv = playUci(c, uci)
    if (!mv) return
    if (mv.captured) sound.capture()
    else sound.move()
    show(c, mv)

    let ok = step.moves.some((m) => norm(m) === norm(uci))
    if (!ok && step.check === 'kpk') {
      const list = kpkList(before)
      const target = turnColor(new Chess(before)) === 'white' ? 'win' : 'draw'
      ok = list.some((m) => norm(m.uci) === norm(uci) && m.result === target)
    } else if (!ok && step.check === 'engine') {
      setStatus('checking')
      const best = await engine.analyze(before, { depth: 12 })
      const after = await engine.analyze(c.fen(), { depth: 12 })
      if (t !== token.current) return
      const pov = (w: number) => (color === 'white' ? w : 100 - w)
      if (best.lines[0] && after.lines[0]) ok = pov(winPercent(best.lines[0])) - pov(winPercent(after.lines[0])) <= 8
    }

    if (!ok) {
      sound.error()
      const n = tries + 1
      setTries(n)
      setStatus('wrong')
      window.setTimeout(() => {
        if (t !== token.current) return
        chessRef.current = new Chess(before)
        setFen(before)
        setLastMove(prev)
      }, 700)
      return
    }

    sound.success()
    setTries(0)
    setNotes((n) => [...n, step.explain])
    const last = stepIdx === ex.steps.length - 1
    if (last) {
      setStatus('done')
      onDone()
      return
    }
    setStatus('stepDone')
    const reply = await opponentReply(c, step)
    await new Promise((r) => setTimeout(r, 600))
    if (t !== token.current) return
    if (reply) {
      const r = playUci(c, reply)
      if (r) {
        if (r.captured) sound.capture()
        else sound.move()
        show(c, r)
      }
    }
    setStepIdx((i) => i + 1)
    setStatus('playing')
  }

  // Dica: depois de 2 erros, mostra a peça (e depois o lance) — só quando o lance é fixo
  const shapes = useMemo<DrawShape[]>(() => {
    if (!step || tries < 2 || step.moves.length === 0) return []
    const { from, to } = parseUci(step.moves[0])
    return tries >= 3 ? [{ orig: from as Key, dest: to as Key, brush: 'green' }] : [{ orig: from as Key, brush: 'green' }]
  }, [step, tries])

  return (
    <>
      <div className="board-row">
        <Board
          chess={chessRef.current}
          fen={fen}
          orientation={color}
          movableColor={status === 'playing' || status === 'wrong' ? color : null}
          lastMove={lastMove}
          shapes={shapes}
          onMove={onMove}
        />
      </div>
      <div className={`feedback ${status === 'wrong' ? 'wrong' : status === 'done' ? 'solved' : ''}`}>
        {status === 'loading' && (usesKpk ? 'Preparando a tabela de finais…' : 'Observe…')}
        {status === 'checking' && 'Conferindo com o Stockfish…'}
        {(status === 'playing' || status === 'stepDone') && step && (
          <span>
            <span className={`dot ${color}`} /> {step.prompt}
          </span>
        )}
        {status === 'wrong' && `❌ Não é esse. ${tries >= 2 && step?.moves.length ? 'Veja a dica no tabuleiro.' : 'Tente de novo.'}`}
        {status === 'done' && '✅ Exemplo concluído!'}
      </div>
      {notes.length > 0 && (
        <div className="card">
          {notes.map((n, i) => (
            <div key={i} className="small">
              {n}
            </div>
          ))}
        </div>
      )}
      {ex.credit && <p className="muted tiny center">{ex.credit}</p>}
    </>
  )
}

export function LessonPage({ id }: { id: string }) {
  const lesson = LESSON_BY_ID[id]
  const [phase, setPhase] = useState<Phase>('theory')
  const [exampleDone, setExampleDone] = useState(false)
  const [count, setCount] = useState({ done: 0, solved: 0 })
  const [doneAt, setDoneAt] = useState<number | null>(null)
  const [bookCount, setBookCount] = useState(0)

  useEffect(() => {
    if (!lesson) return
    void (async () => {
      const done = (await lessonsDone())[id] ?? null
      const c = await lessonPracticeCount(lesson)
      setCount(c)
      // Voltando dos exercícios: abre direto na parte de exercícios (e conclui se já bateu a meta)
      if (await getKV<number | null>(`lessonStart:${id}`, null)) {
        setPhase('practice')
        setExampleDone(true)
      }
      if (!done && c.done >= lesson.practice.count) {
        await markLessonDone(id)
        setDoneAt(Date.now())
      } else setDoneAt(done)
      if (lesson.practice.kind === 'puzzles') setBookCount(await db.bookItems.where('theme').equals(lesson.practice.theme).count())
    })()
  }, [id, lesson])

  if (!lesson) {
    return (
      <div className="page">
        <p>Lição não encontrada.</p>
      </div>
    )
  }

  const p = lesson.practice
  const target = p.count
  const practiceDone = count.done >= target
  const idx = COURSE_ORDER.indexOf(id)
  const nextId = COURSE_ORDER[idx + 1]

  const startPractice = async () => {
    await lessonPracticeStart(id)
    if (p.kind === 'puzzles') navigate(`/puzzle/${bookCount > 0 ? `book:${p.theme}` : p.theme}?licao=${id}`)
    else navigate(`/final/${p.endgame}?licao=${id}`)
  }

  const finish = async () => {
    await markLessonDone(id)
    setDoneAt(Date.now())
  }

  return (
    <div className="page lesson-page">
      <div className="puzzle-header">
        <button className="btn ghost small" onClick={() => navigate('/curso')}>
          ←
        </button>
        <div>
          <div className="puzzle-title">
            {lesson.icon} {lesson.title}
          </div>
          <div className="muted small">
            {lesson.track === 'taticas' ? 'Trilha de Táticas' : 'Trilha de Finais'} · lição {idx + 1} de {COURSE_ORDER.length}
          </div>
        </div>
      </div>

      <PlanBanner kind="lesson" lessonId={id} />

      <div className="lesson-tabs">
        {(['theory', 'example', 'practice'] as Phase[]).map((ph, i) => (
          <button key={ph} className={`chip ${phase === ph ? 'on' : ''}`} onClick={() => setPhase(ph)}>
            {i + 1}. {ph === 'theory' ? 'Explicação' : ph === 'example' ? 'Exemplo' : 'Exercícios'}
            {ph === 'example' && exampleDone ? ' ✓' : ''}
            {ph === 'practice' && practiceDone ? ' ✓' : ''}
          </button>
        ))}
      </div>

      {phase === 'theory' && (
        <>
          <div className="card lesson-text">
            {lesson.theory.map((t, i) => (
              <p key={i}>{t}</p>
            ))}
          </div>
          <div className="card">
            <b>Para lembrar</b>
            <ul className="steps">
              {lesson.keyPoints.map((k, i) => (
                <li key={i}>{k}</li>
              ))}
            </ul>
          </div>
          <button className="btn primary big-btn" onClick={() => setPhase('example')}>
            Ver o exemplo →
          </button>
        </>
      )}

      {phase === 'example' && (
        <>
          <div className="card small">{lesson.example.intro}</div>
          <GuidedBoard key={lesson.id} lesson={lesson} onDone={() => setExampleDone(true)} />
          {exampleDone && (
            <button className="btn primary big-btn" onClick={() => setPhase('practice')}>
              Agora é a sua vez →
            </button>
          )}
        </>
      )}

      {phase === 'practice' && (
        <>
          <div className="card">
            {p.kind === 'puzzles' ? (
              <>
                <b>
                  {target} exercícios de {themeName(p.theme)}
                </b>
                <span className="muted small">
                  {bookCount > 0
                    ? `Primeiro os ${bookCount} exercícios do seu pacote de livros deste tema, depois os do Lichess.`
                    : 'Exercícios na sua faixa de rating. Os que você errar voltam na revisão espaçada.'}
                </span>
              </>
            ) : (
              <>
                <b>Treino: {ENDGAME_BY_KEY[p.endgame].name}</b>
                <span className="muted small">Vença uma vez contra o computador para concluir a lição.</span>
              </>
            )}
            <div className="progress small-bar">
              <div className="progress-fill alt" style={{ width: `${Math.min(100, (count.done / target) * 100)}%` }} />
            </div>
            <span className="small">
              {Math.min(count.done, target)}/{target}
              {p.kind === 'puzzles' && count.done > 0 ? ` · ${count.solved} certos` : ''}
            </span>
          </div>
          {!practiceDone && (
            <button className="btn primary big-btn" onClick={startPractice}>
              {count.done > 0 ? 'Continuar exercícios →' : 'Começar exercícios →'}
            </button>
          )}
          {practiceDone && !doneAt && (
            <button className="btn primary big-btn" onClick={finish}>
              ✅ Concluir lição
            </button>
          )}
        </>
      )}

      {doneAt && (
        <div className="card center">
          <b>🎓 Lição concluída!</b>
          <div className="row gap wrap" style={{ justifyContent: 'center' }}>
            <button className="btn" onClick={() => navigate('/')}>
              Voltar ao plano
            </button>
            {nextId && (
              <button className="btn primary" onClick={() => navigate(`/licao/${nextId}`)}>
                Próxima: {LESSON_BY_ID[nextId].title}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

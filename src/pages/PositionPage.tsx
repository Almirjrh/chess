import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import { Board } from '../components/Board'
import { engine, formatEval, type EngineLine } from '../lib/engine'
import { formatLine, parseUci, pvToSan } from '../lib/chess'
import {
  ASPECT_TITLE,
  computeAspects,
  getPosStats,
  nextQuietPosition,
  recordPos,
  type AspectKey,
  type PosStats,
  type QuietPosition,
  type Verdict,
} from '../lib/aspects'
import { sound } from '../lib/sound'
import { navigate } from '../lib/router'

type Phase = 'loading' | 'empty' | 'aspects' | 'overall' | 'done'

const TARGET_MS = 2 * 60 * 1000
const LABEL: Record<Verdict, string> = { me: 'Eu', even: 'Igual', them: 'Ele' }

function formatTime(ms: number) {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Avaliação do ponto de vista de quem joga. */
function myView(line: EngineLine, white: boolean): EngineLine {
  return white ? line : { ...line, cp: line.cp === undefined ? undefined : -line.cp, mate: line.mate === undefined ? undefined : -line.mate }
}

function overallTruth(line: EngineLine): Verdict {
  if (line.mate !== undefined) return line.mate > 0 ? 'me' : 'them'
  const cp = line.cp ?? 0
  return cp >= 70 ? 'me' : cp <= -70 ? 'them' : 'even'
}

export function PositionPage() {
  const [pos, setPos] = useState<QuietPosition | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [answers, setAnswers] = useState<Verdict[]>([])
  const [overall, setOverall] = useState<Verdict | null>(null)
  const [line, setLine] = useState<EngineLine | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [stats, setStats] = useState<PosStats | null>(null)
  const startRef = useRef(0)
  const tokenRef = useRef(0)
  const recordedRef = useRef(false)

  const chess = useMemo(() => (pos ? new Chess(pos.fen) : new Chess()), [pos])
  const aspects = useMemo(() => (pos ? computeAspects(chess, chess.turn()) : []), [pos, chess])
  const mine = line && pos ? myView(line, pos.color === 'white') : null

  const load = useCallback(async () => {
    const token = ++tokenRef.current
    setPhase('loading')
    setAnswers([])
    setOverall(null)
    setLine(null)
    recordedRef.current = false
    const p = await nextQuietPosition()
    if (token !== tokenRef.current) return
    if (!p) {
      setPhase('empty')
      return
    }
    setPos(p)
    setPhase('aspects')
    startRef.current = Date.now()
    setElapsed(0)
    // O Stockfish avalia em segundo plano enquanto o jogador responde
    engine.analyze(p.fen, { depth: 14 }).then((r) => {
      if (token === tokenRef.current && r.lines[0]) setLine(r.lines[0])
    })
  }, [])

  useEffect(() => {
    void load()
    getPosStats().then(setStats)
    return () => engine.stop()
  }, [load])

  useEffect(() => {
    if (phase !== 'aspects' && phase !== 'overall') return
    const t = window.setInterval(() => setElapsed(Date.now() - startRef.current), 500)
    return () => clearInterval(t)
  }, [phase])

  const answer = (v: Verdict) => {
    const next = [...answers, v]
    setAnswers(next)
    if (next.length >= aspects.length) setPhase('overall')
  }

  const answerOverall = (v: Verdict) => {
    setOverall(v)
    setElapsed(Date.now() - startRef.current)
    setPhase('done')
  }

  // Grava o resultado quando a avaliação do Stockfish estiver pronta
  useEffect(() => {
    if (phase !== 'done' || !mine || !overall || recordedRef.current) return
    recordedRef.current = true
    const results: Partial<Record<AspectKey | 'overall', boolean>> = { overall: overall === overallTruth(mine) }
    aspects.forEach((a, i) => (results[a.key] = answers[i] === a.verdict))
    if (results.overall) sound.success()
    recordPos(results, elapsed).then(setStats)
  }, [phase, mine, overall, aspects, answers, elapsed])

  const shapes = useMemo<DrawShape[]>(() => {
    if (phase === 'done' && line?.pv[0]) {
      const { from, to } = parseUci(line.pv[0])
      return [{ orig: from as Key, dest: to as Key, brush: 'green' }]
    }
    const last = aspects[answers.length - 1]
    if (!last) return []
    return [
      ...last.mine.map((s) => ({ orig: s as Key, brush: 'green' })),
      ...last.theirs.map((s) => ({ orig: s as Key, brush: 'red' })),
    ]
  }, [phase, line, aspects, answers])

  if (phase === 'empty') {
    return (
      <div className="page">
        <div className="card center">
          <h2>Nenhuma posição encontrada</h2>
          <button className="btn primary" onClick={() => navigate('/taticas')}>
            Voltar
          </button>
        </div>
      </div>
    )
  }

  const current = phase === 'aspects' ? aspects[answers.length] : null
  const sideText = pos?.color === 'white' ? 'brancas' : 'pretas'
  const answered = aspects.slice(0, answers.length).map((a, i) => ({ a, given: answers[i] }))
  const hits = answered.filter((x) => x.given === x.a.verdict).length
  const truth = mine ? overallTruth(mine) : null

  return (
    <div className="page puzzle-page">
      <div className="puzzle-header">
        <button className="btn ghost small" onClick={() => navigate('/taticas')}>
          ←
        </button>
        <div>
          <div className="puzzle-title">♟️ Análise da posição</div>
          {pos && (
            <div className="muted small">
              <span className={`dot ${pos.color}`} /> Você é as {sideText} · meta 2 min
            </div>
          )}
        </div>
        {phase !== 'loading' && (
          <span className={`timer ${phase === 'done' ? 'muted' : elapsed > TARGET_MS ? 'neg' : ''}`}>⏱ {formatTime(elapsed)}</span>
        )}
      </div>

      <div className="board-row">
        <Board chess={chess} fen={chess.fen()} orientation={pos?.color ?? 'white'} movableColor={null} shapes={shapes} />
      </div>

      {phase === 'loading' && <div className="feedback">Carregando…</div>}

      {current && (
        <div className="card step-card">
          <div className="step-dots">
            {aspects.map((a, i) => (
              <span key={a.key} className={`step-dot ${i < answers.length ? 'past' : i === answers.length ? 'now' : ''}`} />
            ))}
          </div>
          <b>
            {answers.length + 1}/{aspects.length} · {current.title}
          </b>
          <div className="step-question">{current.question}</div>
          <VerdictButtons onPick={answer} />
        </div>
      )}

      {phase === 'overall' && (
        <div className="card step-card">
          <b>Veredito</b>
          <div className="step-question">Somando tudo, quem está melhor?</div>
          <VerdictButtons onPick={answerOverall} />
        </div>
      )}

      {phase === 'done' && (
        <div className="card">
          <div className="row between">
            <b>
              {hits}/{aspects.length} aspectos certos
            </b>
            <span className={elapsed <= TARGET_MS ? 'pos' : 'neg'}>⏱ {formatTime(elapsed)}</span>
          </div>
          {!mine ? (
            <div className="muted small">Stockfish calculando o veredito…</div>
          ) : (
            <>
              <div className="step-notes">
                <div>
                  {overall === truth ? '✅' : '❌'} Veredito: você disse <b>{LABEL[overall!]}</b>. Stockfish: {formatEval(mine)} para você
                  {truth === 'even' ? ' (equilibrado)' : truth === 'me' ? ' (você está melhor)' : ' (ele está melhor)'}.
                </div>
                {line?.pv.length ? (
                  <div className="muted small">Melhor continuação: {formatLine(chess.fen(), pvToSan(chess.fen(), line.pv, 5))}</div>
                ) : null}
              </div>
              <Plan aspects={aspects} />
            </>
          )}
        </div>
      )}

      {phase === 'done' && pos && (
        <div className="actions">
          <button className="btn" onClick={() => navigate(`/analise?fen=${encodeURIComponent(pos.fen)}&o=${pos.color}`)}>
            🔍 Analisar
          </button>
          <button className="btn primary" onClick={() => void load()}>
            Próxima →
          </button>
        </div>
      )}

      {answered.length > 0 && (
        <div className="card">
          {[...answered].reverse().map(({ a, given }) => (
            <div key={a.key} className="aspect-row">
              <div className="row between">
                <b>
                  {given === a.verdict ? '✅' : '❌'} {a.title}
                </b>
                <span className="small">
                  {given === a.verdict ? LABEL[a.verdict] : `você: ${LABEL[given]} · certo: ${LABEL[a.verdict]}`}
                </span>
              </div>
              <div className="muted small">{a.why}</div>
            </div>
          ))}
        </div>
      )}

      {stats && stats.done > 0 && <StatsCard stats={stats} />}
    </div>
  )
}

function VerdictButtons({ onPick }: { onPick: (v: Verdict) => void }) {
  return (
    <div className="verdict-row">
      {(['me', 'even', 'them'] as Verdict[]).map((v) => (
        <button key={v} className="chip" onClick={() => onPick(v)}>
          {LABEL[v]}
        </button>
      ))}
    </div>
  )
}

function Plan({ aspects }: { aspects: ReturnType<typeof computeAspects> }) {
  const lines = aspects
    .filter((a) => a.verdict !== 'even')
    .map((a) => (a.verdict === 'me' ? `👍 ${a.planBetter}` : `⚠️ ${a.planWorse}`))
    .slice(0, 4)
  return (
    <div className="step-notes">
      <b>Plano</b>
      {lines.length ? (
        lines.map((l, i) => <div key={i}>{l}</div>)
      ) : (
        <div>Posição equilibrada em tudo: melhore a sua pior peça e dispute o centro.</div>
      )}
    </div>
  )
}

function StatsCard({ stats }: { stats: PosStats }) {
  const keys = [...(Object.keys(ASPECT_TITLE) as AspectKey[]), 'overall' as const]
  return (
    <div className="card">
      <div className="row between">
        <b>Seus acertos por aspecto</b>
        <span className="muted small">
          {stats.done} posições · média {formatTime(stats.totalMs / stats.done)}
        </span>
      </div>
      {keys.map((k) => {
        const s = stats.steps[k]
        if (!s) return null
        const pct = Math.round((s.ok / s.total) * 100)
        return (
          <div key={k} className="row between small">
            <span className="muted">{k === 'overall' ? 'Veredito geral' : ASPECT_TITLE[k]}</span>
            <span className={pct >= 70 ? 'pos' : pct < 50 ? 'neg' : ''}>
              {pct}% <span className="muted tiny">{s.total}</span>
            </span>
          </div>
        )
      })}
    </div>
  )
}

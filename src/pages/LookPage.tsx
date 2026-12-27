import { useCallback, useEffect, useMemo, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import { Board } from '../components/Board'
import { formatLine, parseUci, playUci, pvToSan, toPortuguese } from '../lib/chess'
import {
  checksAndCaptures,
  dangerous,
  getLookStats,
  isGoodMove,
  loosePieces,
  material,
  nextLookPosition,
  pieceName,
  recordLook,
  STEP_LABEL,
  type LookPosition,
  type LookStats,
  type StepKey,
} from '../lib/look'
import { sound } from '../lib/sound'
import { themeName } from '../lib/themes'
import { navigate } from '../lib/router'

type Phase = 'loading' | 'empty' | 'material' | 'threats' | 'loose' | 'cct' | 'candidates' | 'choose' | 'done'
type Results = Partial<Record<StepKey, boolean>>
type MatAnswer = 'ahead' | 'even' | 'behind'

const STEPS: { phase: Phase; title: string; question: string; help: string }[] = [
  { phase: 'material', title: 'Material', question: 'Quem está na frente em material?', help: 'Some os pontos das peças dos dois lados.' },
  {
    phase: 'threats',
    title: 'Ameaças dele',
    question: 'O que o adversário ameaça?',
    help: 'Veja o lance que ele acabou de jogar (casas destacadas). Toque nas SUAS peças em perigo: atacadas e sem defesa, atacadas por uma peça de menor valor ou com mais atacantes do que defensores.',
  },
  {
    phase: 'loose',
    title: 'Peças soltas',
    question: 'Quais peças estão soltas?',
    help: 'Toque nas peças dos dois lados que nenhuma peça amiga defende. Não conte Reis nem peões.',
  },
  { phase: 'cct', title: 'Xeques e capturas', question: 'O que você pode forçar?', help: 'Conte os seus lances que dão xeque e os que capturam alguma peça.' },
  {
    phase: 'candidates',
    title: 'Lances candidatos',
    question: 'Quais lances merecem ser olhados?',
    help: 'Jogue no tabuleiro 2 ou 3 lances (comece pelos xeques, capturas e ameaças). Eles não são executados: servem só de lista.',
  },
]

const STEP_NO: Partial<Record<Phase, number>> = { material: 1, threats: 2, loose: 3, cct: 4, candidates: 5, choose: 5 }

const TRUTH_TEXT: Record<MatAnswer, string> = { ahead: 'na frente', even: 'igual', behind: 'atrás' }

export function LookPage() {
  const [pos, setPos] = useState<LookPosition | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [board, setBoard] = useState(() => new Chess())
  const [checked, setChecked] = useState(false)
  const [marks, setMarks] = useState<Set<string>>(new Set())
  const [counts, setCounts] = useState<{ checks: number | null; captures: number | null }>({ checks: null, captures: null })
  const [cands, setCands] = useState<string[]>([])
  const [chosen, setChosen] = useState<string | null>(null)
  const [results, setResults] = useState<Results>({})
  const [notes, setNotes] = useState<string[]>([])
  const [stats, setStats] = useState<LookStats | null>(null)

  const load = useCallback(async () => {
    setPhase('loading')
    const p = await nextLookPosition()
    if (!p) {
      setPhase('empty')
      return
    }
    setPos(p)
    setBoard(new Chess(p.fen))
    setChecked(false)
    setMarks(new Set())
    setCounts({ checks: null, captures: null })
    setCands([])
    setChosen(null)
    setResults({})
    setNotes([])
    setPhase('material')
  }, [])

  useEffect(() => {
    void load()
    getLookStats().then(setStats)
  }, [load])

  // Fatos da posição, calculados uma vez por exercício
  const facts = useMemo(() => {
    if (!pos) return null
    const c = new Chess(pos.fen)
    const me = c.turn()
    return {
      chess: c,
      me,
      mat: material(c),
      danger: dangerous(c, me),
      loose: loosePieces(c),
      cc: checksAndCaptures(c),
      legal: c.moves().length,
    }
  }, [pos])

  const go = (next: Phase) => {
    setPhase(next)
    setChecked(false)
    setMarks(new Set())
    setNotes([])
  }

  const conclude = (key: StepKey, ok: boolean, lines: string[]) => {
    setResults((r) => ({ ...r, [key]: ok }))
    setNotes(lines)
    setChecked(true)
    if (ok) sound.success()
  }

  // ---------- respostas de cada passo ----------

  const answerMaterial = (a: MatAnswer) => {
    if (!facts) return
    const mine = facts.me === 'w' ? facts.mat.w : facts.mat.b
    const theirs = facts.me === 'w' ? facts.mat.b : facts.mat.w
    const diff = mine - theirs
    const truth: MatAnswer = diff > 0 ? 'ahead' : diff < 0 ? 'behind' : 'even'
    conclude('material', a === truth, [
      a === truth ? `✅ Isso: você está ${TRUTH_TEXT[truth]}.` : `❌ Você está ${TRUTH_TEXT[truth]}.`,
      `Você ${mine} pontos × adversário ${theirs}${diff ? ` (${diff > 0 ? '+' : ''}${diff})` : ''}`,
      'Peão 1 · Cavalo e Bispo 3 · Torre 5 · Dama 9',
    ])
  }

  const checkMarks = (key: 'threats' | 'loose') => {
    if (!facts) return
    const expected = new Set<string>(key === 'threats' ? facts.danger.keys() : facts.loose)
    const missed = [...expected].filter((s) => !marks.has(s))
    const wrong = [...marks].filter((s) => !expected.has(s))
    const name = (s: string) => pieceName(facts.chess, s as Square)
    const lines: string[] = []
    if (!missed.length && !wrong.length) lines.push(expected.size ? '✅ Achou todas.' : '✅ Isso: não há nenhuma.')
    else {
      if (missed.length) lines.push(`🟡 Faltou: ${missed.map(name).join(', ')}`)
      if (wrong.length) lines.push(`🔴 Não conta: ${wrong.map(name).join(', ')}`)
    }
    if (key === 'threats') {
      facts.danger.forEach((att, sq) => lines.push(`${name(sq)} ← atacado por ${name(att)}`))
    }
    conclude(key, !missed.length && !wrong.length, lines)
  }

  const checkCounts = () => {
    if (!facts || counts.checks === null || counts.captures === null) return
    const c = facts.cc.checks.length
    const k = facts.cc.captures.length
    const ok = Math.min(c, 6) === counts.checks && Math.min(k, 6) === counts.captures
    conclude('cct', ok, [
      `${ok ? '✅' : '❌'} Você tem ${c} ${c === 1 ? 'xeque' : 'xeques'} (setas amarelas) e ${k} ${k === 1 ? 'captura' : 'capturas'} (setas vermelhas).`,
    ])
  }

  const onSelect = (sq: string) => {
    if ((phase !== 'threats' && phase !== 'loose') || checked || !facts) return
    if (!facts.chess.get(sq as Square)) return
    setMarks((prev) => {
      const n = new Set(prev)
      if (n.has(sq)) n.delete(sq)
      else n.add(sq)
      return n
    })
  }

  const onMove = (uci: string) => {
    if (phase !== 'candidates' || !pos) return
    setBoard(new Chess(pos.fen)) // o lance é só uma anotação: volta a posição
    if (!playUci(new Chess(pos.fen), uci) || cands.includes(uci)) return
    if (cands.length >= 3) {
      setNotes(['Máximo de 3 candidatos. Remova um para trocar.'])
      return
    }
    sound.move()
    setNotes([])
    setCands((c) => [...c, uci])
  }

  const san = useCallback(
    (uci: string) => {
      if (!pos) return uci
      const m = playUci(new Chess(pos.fen), uci)
      return m ? toPortuguese(m.san) : uci
    },
    [pos],
  )

  const confirmCandidates = () => {
    if (!pos) return
    const ok = cands.some((u) => isGoodMove(pos.fen, u, pos.best))
    setResults((r) => ({ ...r, candidates: ok }))
    if (cands.length === 1) finish(cands[0], { ...results, candidates: ok })
    else go('choose')
  }

  const finish = (uci: string, base: Results) => {
    if (!pos) return
    const final: Results = { ...base, choice: isGoodMove(pos.fen, uci, pos.best) }
    setChosen(uci)
    setResults(final)
    setPhase('done')
    setNotes([])
    if (final.choice) sound.success()
    recordLook(final).then(setStats)
  }

  // ---------- desenho no tabuleiro ----------

  const shapes = useMemo<DrawShape[]>(() => {
    if (!pos || !facts) return []
    const out: DrawShape[] = []
    const circle = (sq: string, brush: string) => out.push({ orig: sq as Key, brush })
    const arrow = (from: string, to: string, brush: string) => out.push({ orig: from as Key, dest: to as Key, brush })

    if (phase === 'threats' || phase === 'loose') {
      const expected = new Set<string>(phase === 'threats' ? facts.danger.keys() : facts.loose)
      if (!checked) marks.forEach((m) => circle(m, 'blue'))
      else {
        marks.forEach((m) => circle(m, expected.has(m) ? 'green' : 'red'))
        expected.forEach((e) => !marks.has(e) && circle(e, 'yellow'))
        if (phase === 'threats') facts.danger.forEach((att, sq) => arrow(att, sq, 'red'))
      }
    } else if (phase === 'cct' && checked) {
      facts.cc.checks.forEach((m) => arrow(m.from, m.to, 'yellow'))
      facts.cc.captures.forEach((m) => arrow(m.from, m.to, 'red'))
    } else if (phase === 'candidates' || phase === 'choose') {
      cands.forEach((u) => {
        const { from, to } = parseUci(u)
        arrow(from, to, 'blue')
      })
    } else if (phase === 'done') {
      const best = parseUci(pos.best)
      arrow(best.from, best.to, 'green')
      if (chosen && chosen !== pos.best) {
        const mine = parseUci(chosen)
        arrow(mine.from, mine.to, 'red')
      }
    }
    return out
  }, [pos, facts, phase, checked, marks, cands, chosen])

  // ---------- tela ----------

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

  const step = STEPS.find((s) => s.phase === phase) ?? (phase === 'choose' ? STEPS[4] : null)
  const sideText = pos?.color === 'white' ? 'brancas' : 'pretas'
  const minCands = facts ? Math.min(2, facts.legal) : 2

  return (
    <div className="page puzzle-page">
      <div className="puzzle-header">
        <button className="btn ghost small" onClick={() => navigate('/taticas')}>
          ←
        </button>
        <div>
          <div className="puzzle-title">🧠 Treino de olhar</div>
          {pos && phase !== 'done' && phase !== 'loading' && (
            <div className="muted small">
              <span className={`dot ${pos.color}`} /> Vez das {sideText} · passo {STEP_NO[phase]}/5
            </div>
          )}
        </div>
      </div>

      <div className="board-row">
        <Board
          chess={board}
          fen={pos?.fen ?? board.fen()}
          orientation={pos?.color ?? 'white'}
          movableColor={phase === 'candidates' ? (pos?.color ?? null) : null}
          lastMove={pos?.last}
          shapes={shapes}
          onMove={onMove}
          onSelect={onSelect}
        />
      </div>

      {phase === 'loading' && <div className="feedback">Carregando…</div>}

      {step && phase !== 'loading' && (
        <div className="card step-card">
          <div className="step-dots">
            {STEPS.map((s, i) => (
              <span key={s.phase} className={`step-dot ${i + 1 < (STEP_NO[phase] ?? 0) ? 'past' : i + 1 === STEP_NO[phase] ? 'now' : ''}`} />
            ))}
          </div>
          <b>{phase === 'choose' ? 'Escolha final' : step.title}</b>
          <div className="step-question">{phase === 'choose' ? 'Entre os seus candidatos, qual você joga?' : step.question}</div>
          {!checked && phase !== 'choose' && <div className="muted small">{step.help}</div>}

          {phase === 'material' && !checked && (
            <div className="chip-row">
              <button className="chip" onClick={() => answerMaterial('ahead')}>
                Estou na frente
              </button>
              <button className="chip" onClick={() => answerMaterial('even')}>
                Igual
              </button>
              <button className="chip" onClick={() => answerMaterial('behind')}>
                Estou atrás
              </button>
            </div>
          )}

          {phase === 'cct' && !checked && (
            <>
              <CountPick label="Xeques" value={counts.checks} onChange={(v) => setCounts((c) => ({ ...c, checks: v }))} />
              <CountPick label="Capturas" value={counts.captures} onChange={(v) => setCounts((c) => ({ ...c, captures: v }))} />
              <button className="btn primary" disabled={counts.checks === null || counts.captures === null} onClick={checkCounts}>
                Conferir
              </button>
            </>
          )}

          {(phase === 'threats' || phase === 'loose') && !checked && (
            <button className="btn primary" onClick={() => checkMarks(phase)}>
              {marks.size === 0 ? 'Nenhuma' : `Conferir (${marks.size})`}
            </button>
          )}

          {phase === 'candidates' && (
            <>
              <div className="chip-row">
                {cands.map((u) => (
                  <button key={u} className="chip on" onClick={() => setCands((c) => c.filter((x) => x !== u))}>
                    {san(u)} ✕
                  </button>
                ))}
                {cands.length === 0 && <span className="muted small">Nenhum lance ainda — jogue no tabuleiro.</span>}
              </div>
              <button className="btn primary" disabled={cands.length < minCands} onClick={confirmCandidates}>
                {cands.length < minCands ? `Escolha pelo menos ${minCands}` : 'Pronto'}
              </button>
            </>
          )}

          {phase === 'choose' && (
            <div className="chip-row">
              {cands.map((u) => (
                <button key={u} className="chip big" onClick={() => finish(u, results)}>
                  {san(u)}
                </button>
              ))}
            </div>
          )}

          {notes.length > 0 && (
            <div className={`step-notes ${checked && results[(phase as StepKey)] ? 'ok' : ''}`}>
              {notes.map((n, i) => (
                <div key={i}>{n}</div>
              ))}
            </div>
          )}

          {checked && (
            <button className="btn primary" onClick={() => go(phase === 'material' ? 'threats' : phase === 'threats' ? 'loose' : phase === 'loose' ? 'cct' : 'candidates')}>
              Continuar →
            </button>
          )}
        </div>
      )}

      {phase === 'done' && pos && facts && (
        <Summary pos={pos} results={results} chosen={chosen} cands={cands} san={san} />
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

      {stats && stats.done > 0 && <StatsCard stats={stats} />}
    </div>
  )
}

function CountPick({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="muted small">{label}</div>
      <div className="chip-row">
        {[0, 1, 2, 3, 4, 5, 6].map((n) => (
          <button key={n} className={`chip count ${value === n ? 'on' : ''}`} onClick={() => onChange(n)}>
            {n === 6 ? '6+' : n}
          </button>
        ))}
      </div>
    </div>
  )
}

function describeBest(fen: string, uci: string): string {
  const m = playUci(new Chess(fen), uci)
  if (!m) return 'um lance'
  if (m.san.includes('#')) return 'um xeque-mate'
  if (m.san.includes('+')) return 'um xeque'
  if (m.captured) return 'uma captura'
  return 'um lance tranquilo, sem xeque nem captura'
}

function Summary({
  pos,
  results,
  chosen,
  cands,
  san,
}: {
  pos: LookPosition
  results: Results
  chosen: string | null
  cands: string[]
  san: (u: string) => string
}) {
  const line = formatLine(pos.fen, pvToSan(pos.fen, pos.line, 6))
  const missedBest = !results.candidates
  return (
    <div className="card">
      <b>{results.choice ? '✅ Você achou o melhor lance!' : '❌ Não era o melhor lance'}</b>
      <div className="result-rows">
        {(Object.keys(STEP_LABEL) as StepKey[]).map((k) =>
          results[k] === undefined ? null : (
            <div key={k} className="row between">
              <span className="muted">{STEP_LABEL[k]}</span>
              <span>{results[k] ? '✅' : '❌'}</span>
            </div>
          ),
        )}
      </div>
      <div className="step-notes">
        <div>
          Melhor lance: <b>{san(pos.best)}</b>, {describeBest(pos.fen, pos.best)}.
        </div>
        <div className="muted small">Linha: {line}</div>
        {chosen && chosen !== pos.best && !results.choice && (
          <div className="muted small">
            Você jogaria {san(chosen)} (seta vermelha). Seus candidatos: {cands.map(san).join(', ')}.
          </div>
        )}
        {missedBest && (
          <div className="muted small">O melhor lance não estava entre os seus candidatos: volte aos xeques, capturas e ameaças.</div>
        )}
      </div>
      <div className="tags">
        {pos.puzzle.themes.map((t) => (
          <span key={t} className="tag">
            {themeName(t)}
          </span>
        ))}
      </div>
    </div>
  )
}

function StatsCard({ stats }: { stats: LookStats }) {
  return (
    <div className="card">
      <div className="row between">
        <b>Seus acertos por passo</b>
        <span className="muted small">{stats.done} posições</span>
      </div>
      {(Object.keys(STEP_LABEL) as StepKey[]).map((k) => {
        const s = stats.steps[k]
        if (!s) return null
        const pct = Math.round((s.ok / s.total) * 100)
        return (
          <div key={k} className="row between small">
            <span className="muted">{STEP_LABEL[k]}</span>
            <span className={pct >= 70 ? 'pos' : pct < 50 ? 'neg' : ''}>{pct}%</span>
          </div>
        )
      })}
    </div>
  )
}

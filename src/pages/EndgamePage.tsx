import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Chess } from 'chess.js'
import type { DrawShape } from 'chessground/draw'
import type { Key } from 'chessground/types'
import { Board } from '../components/Board'
import { PlanBanner } from '../components/PlanBanner'
import { engine } from '../lib/engine'
import { parseUci, playUci, toPortuguese } from '../lib/chess'
import { ENDGAME_BY_KEY, randomPosition, recordEndgame, type EndgameKey } from '../lib/endgames'
import { fromFen, prepareKpk, scoredMoves } from '../lib/kpk'
import { sound } from '../lib/sound'
import { navigate } from '../lib/router'

type Status = 'preparing' | 'playing' | 'thinking' | 'wrong' | 'won' | 'lost'

const PIECE_NAME: Record<string, string> = { q: 'Dama', r: 'Torre' }

/** Lance da tabela de Rei e peão já convertido para a orientação real do tabuleiro. */
function kpkMoves(fen: string) {
  const p = fromFen(fen)
  if (!p) return []
  const flipSq = (s: string) => s[0] + (9 - Number(s[1]))
  return scoredMoves(p).map((m) => ({
    ...m,
    uci: p.flip ? flipSq(m.uci.slice(0, 2)) + flipSq(m.uci.slice(2, 4)) + m.uci.slice(4) : m.uci,
  }))
}

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)]

export function EndgamePage({ endgame, lessonId }: { endgame: EndgameKey; lessonId?: string }) {
  const info = ENDGAME_BY_KEY[endgame]
  const chessRef = useRef(new Chess())
  const [fen, setFen] = useState(chessRef.current.fen())
  const [startFen, setStartFen] = useState('')
  const [lastMove, setLastMove] = useState<[string, string]>()
  const [status, setStatus] = useState<Status>('preparing')
  const [msg, setMsg] = useState('')
  const [errors, setErrors] = useState(0)
  const [hints, setHints] = useState(0)
  const [moves, setMoves] = useState(0)
  const [par, setPar] = useState(info.par)
  const [hintMove, setHintMove] = useState<string | null>(null)
  const [stars, setStars] = useState(0)
  const [showSteps, setShowSteps] = useState(false)
  const started = useRef(Date.now())
  const token = useRef(0)
  const timers = useRef<number[]>([])
  const isMate = info.kind === 'mate'

  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms))

  const setPosition = useCallback((f: string, move?: { from: string; to: string }) => {
    chessRef.current = new Chess(f)
    setFen(f)
    setLastMove(move ? [move.from, move.to] : undefined)
  }, [])

  const start = useCallback(
    async (f?: string) => {
      const t = ++token.current
      timers.current.forEach(clearTimeout)
      timers.current = []
      engine.stop()
      setStatus('preparing')
      setMsg('')
      setErrors(0)
      setHints(0)
      setMoves(0)
      setHintMove(null)
      setStars(0)
      if (!isMate) await prepareKpk()
      const pos = f ?? randomPosition(endgame)
      if (t !== token.current) return
      setStartFen(pos)
      setPosition(pos)
      setPar(info.par)
      started.current = Date.now()
      if (isMate) {
        // Quantos lances o mate leva com jogo perfeito (para as estrelas)
        const r = await engine.analyze(pos, { depth: 18 })
        if (t !== token.current) return
        const mate = r.lines[0]?.mate
        if (mate && mate > 0) setPar(mate)
      }
      setStatus('playing')
    },
    [endgame, info.par, isMate, setPosition],
  )

  useEffect(() => {
    void start()
    const list = timers.current
    return () => {
      token.current++
      list.forEach(clearTimeout)
      engine.stop()
    }
  }, [start])

  const finish = useCallback(
    (won: boolean, e: number, userMoves: number) => {
      let s = 0
      if (won) {
        if (isMate) s = e === 0 && userMoves <= par + 3 ? 3 : e <= 1 && userMoves <= Math.round(par * 1.6) + 4 ? 2 : 1
        else s = e === 0 ? 3 : e === 1 ? 2 : 1
      }
      setStars(s)
      setStatus(won ? 'won' : 'lost')
      if (won) sound.success()
      else sound.error()
      void recordEndgame(endgame, s, Date.now() - started.current)
    },
    [endgame, isMate, par],
  )

  /** Lance errado: mostra o motivo e desfaz depois de um instante. */
  const reject = (before: string, text: string, prevMove?: [string, string]) => {
    sound.error()
    setErrors((n) => n + 1)
    setStatus('wrong')
    setMsg(text)
    const t = token.current
    later(() => {
      if (t !== token.current) return
      chessRef.current = new Chess(before)
      setFen(before)
      setLastMove(prevMove)
      setStatus('playing')
    }, 1400)
  }

  const reply = async (c: Chess, t: number, e: number, userMoves: number) => {
    setStatus('thinking')
    let uci: string | null = null
    if (isMate) {
      const r = await engine.analyze(c.fen(), { depth: 10 })
      uci = r.bestmove
    } else {
      const list = kpkMoves(c.fen())
      if (!list.length) return
      if (info.kind === 'attack') {
        // Defensor perfeito: o lance que mais demora a perder
        const max = Math.max(...list.map((m) => m.dtc))
        uci = pick(list.filter((m) => m.dtc === max)).uci
      } else {
        // Atacante "malandro": o lance que deixa menos defesas para você
        const options = list.filter((m) => m.result === 'draw' && !(m.uci.length > 4 && m.dtc === 0))
        const scored = (options.length ? options : list).map((m) => {
          const next = new Chess(c.fen())
          playUci(next, m.uci)
          const replies = kpkMoves(next.fen())
          return { m, good: replies.filter((x) => x.result === 'draw').length || 99 }
        })
        const min = Math.min(...scored.map((s) => s.good))
        uci = pick(scored.filter((s) => s.good === min)).m.uci
      }
    }
    if (t !== token.current) return
    await new Promise((r) => setTimeout(r, 350))
    if (t !== token.current || !uci) return
    const mv = playUci(c, uci)
    if (!mv) return
    if (mv.captured) sound.capture()
    else sound.move()
    setPosition(c.fen(), mv)
    if (info.kind === 'defend' && c.isStalemate()) {
      setMsg('🤝 Afogado: empate! Você segurou.')
      finish(true, e, userMoves)
      return
    }
    setStatus('playing')
  }

  const onMove = (uci: string) => {
    if (status !== 'playing') return
    const t = token.current
    const before = chessRef.current.fen()
    const prev = lastMove
    const kpkBefore = isMate ? [] : kpkMoves(before)
    const c = new Chess(before)
    const mv = playUci(c, uci)
    if (!mv) return
    if (mv.captured) sound.capture()
    else sound.move()
    setPosition(c.fen(), mv)
    setHintMove(null)
    setMsg('')
    const userMoves = moves + 1
    setMoves(userMoves)

    if (isMate) {
      if (c.isCheckmate()) {
        setMsg(`🏁 Xeque-mate em ${userMoves} lances!`)
        finish(true, errors + hints, userMoves)
        return
      }
      if (c.isStalemate()) {
        setMoves(moves)
        reject(before, '😬 Afogado! O Rei preto não tem lances e não está em xeque — isso é empate. Tente outro lance.', prev)
        return
      }
      const hanging = c.moves({ verbose: true }).find((m) => m.captured)
      if (hanging) {
        setMoves(moves)
        reject(before, `⚠️ A sua ${PIECE_NAME[hanging.captured!] ?? 'peça'} ficou sem defesa ao lado do Rei preto. Tente de novo.`, prev)
        return
      }
      if (userMoves >= info.maxMoves) {
        setMsg(`⌛ Passou de ${info.maxMoves} lances. Reveja a técnica e tente de novo.`)
        finish(false, errors, userMoves)
        return
      }
      void reply(c, t, errors + hints, userMoves)
      return
    }

    // Rei e peão: a tabela diz se o lance mantém o resultado
    const scored = kpkBefore.find((m) => m.uci.slice(0, 4) === uci.slice(0, 4))
    if (info.kind === 'attack') {
      if (!scored || scored.result === 'draw') {
        setMoves(moves)
        reject(
          before,
          mv.promotion
            ? '❌ O Rei preto captura a nova Dama. Primeiro proteja a casa de promoção com o seu Rei.'
            : '❌ Esse lance deixa as pretas empatarem. Pense na oposição e nas casas-chave.',
          prev,
        )
        return
      }
      if (mv.promotion) {
        if (c.isStalemate()) {
          setMoves(moves)
          reject(before, '😬 Afogado! Promova de outro jeito (ou a Torre) para não empatar.', prev)
          return
        }
        if (mv.promotion === 'b' || mv.promotion === 'n') {
          setMoves(moves)
          reject(before, '❌ Promova a Dama (ou Torre): com Bispo ou Cavalo não dá mate.', prev)
          return
        }
        setMsg(`👑 Promoveu! Vitória em ${userMoves} lances.`)
        finish(true, errors + hints, userMoves)
        return
      }
      void reply(c, t, errors + hints, userMoves)
      return
    }

    // Defesa
    if (mv.captured) {
      setMsg('🎉 Capturou o peão: empate garantido!')
      finish(true, errors + hints, userMoves)
      return
    }
    if (!scored || scored.result === 'win') {
      setMoves(moves)
      reject(before, '❌ Assim as brancas ganham. Procure a oposição ou a casa da frente do peão.', prev)
      return
    }
    if (userMoves >= info.maxMoves) {
      setMsg(`🛡️ Segurou por ${userMoves} lances: empate!`)
      finish(true, errors + hints, userMoves)
      return
    }
    void reply(c, t, errors + hints, userMoves)
  }

  const hint = async () => {
    if (status !== 'playing') return
    setHints((h) => h + 1)
    if (isMate) {
      const t = token.current
      setStatus('thinking')
      const r = await engine.analyze(chessRef.current.fen(), { depth: 14 })
      if (t !== token.current) return
      setHintMove(r.bestmove)
      setStatus('playing')
      return
    }
    const list = kpkMoves(chessRef.current.fen())
    const good =
      info.kind === 'attack'
        ? list.filter((m) => m.result === 'win').sort((a, b) => a.dtc - b.dtc)
        : list.filter((m) => m.result === 'draw')
    if (good[0]) setHintMove(good[0].uci)
  }

  const shapes = useMemo<DrawShape[]>(() => {
    if (!hintMove) return []
    const { from, to } = parseUci(hintMove)
    return [{ orig: from as Key, dest: to as Key, brush: 'green' }]
  }, [hintMove])

  const finished = status === 'won' || status === 'lost'
  const color = info.color

  return (
    <div className="page puzzle-page">
      <div className="puzzle-header">
        <button className="btn ghost small" onClick={() => navigate(lessonId ? `/licao/${lessonId}` : '/finais')}>
          ←
        </button>
        <div>
          <div className="puzzle-title">
            {info.icon} {info.name}
          </div>
          <div className="muted small">{info.goal}</div>
        </div>
        {isMate && status !== 'preparing' && (
          <span className="timer">
            {moves}/{info.maxMoves}
          </span>
        )}
      </div>

      {lessonId ? (
        <button className={`plan-banner ${status === 'won' ? 'done' : ''}`} onClick={() => navigate(`/licao/${lessonId}`)}>
          <span>📘 Exercício da lição</span>
          <b>{status === 'won' ? 'Concluir lição →' : 'vença uma vez'}</b>
        </button>
      ) : (
        <PlanBanner kind="endgame" endgame={endgame} />
      )}

      <div className="board-row">
        <Board
          chess={chessRef.current}
          fen={fen}
          orientation={color}
          movableColor={status === 'playing' ? color : null}
          lastMove={lastMove}
          shapes={shapes}
          onMove={onMove}
        />
      </div>

      <div className={`feedback ${status === 'won' ? 'solved' : status === 'lost' ? 'failed' : status}`}>
        {status === 'preparing' && (isMate ? 'Preparando a posição…' : 'Preparando a tabela de finais (só na 1ª vez demora)…')}
        {status === 'thinking' && 'O computador está pensando…'}
        {status === 'playing' &&
          (msg || (
            <span>
              <span className={`dot ${color}`} /> Você joga com as <b>{color === 'white' ? 'brancas' : 'pretas'}</b>
              {isMate ? ` · mate ideal: ${par} lances` : ''}
            </span>
          ))}
        {(status === 'wrong' || finished) && msg}
      </div>

      {finished && (
        <div className="card center">
          <div className="stars">{status === 'won' ? '⭐'.repeat(stars) + '☆'.repeat(3 - stars) : '—'}</div>
          <div className="small muted">
            {isMate ? `${moves} lances (ideal ${par})` : `${moves} lances`} · {errors} {errors === 1 ? 'erro' : 'erros'} ·{' '}
            {hints} {hints === 1 ? 'dica' : 'dicas'}
          </div>
          {status === 'won' && stars < 3 && (
            <div className="small">
              {isMate ? 'Para 3 estrelas: sem erros, sem dicas e perto do número ideal de lances.' : 'Para 3 estrelas: sem erros e sem dicas.'}
            </div>
          )}
        </div>
      )}

      {(showSteps || finished) && (
        <div className="card">
          <b>Como fazer</b>
          <ol className="steps">
            {info.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </div>
      )}

      <div className="actions">
        {!finished ? (
          <>
            <button className="btn" onClick={() => setShowSteps((v) => !v)}>
              📖 Técnica
            </button>
            <button className="btn" disabled={status !== 'playing'} onClick={hint}>
              💡 Dica
            </button>
            <button className="btn" disabled={status === 'preparing'} onClick={() => start(startFen)}>
              ↺ Recomeçar
            </button>
          </>
        ) : (
          <>
            <button className="btn" onClick={() => start(startFen)}>
              ↺ Mesma posição
            </button>
            {lessonId && status === 'won' ? (
              <button className="btn primary" onClick={() => navigate(`/licao/${lessonId}`)}>
                Concluir lição ✓
              </button>
            ) : (
              <button className="btn primary" onClick={() => start()}>
                Nova posição →
              </button>
            )}
          </>
        )}
      </div>
      {hintMove && status === 'playing' && (
        <p className="muted small center">Dica: {toPortuguese(playUci(new Chess(fen), hintMove)?.san ?? '')}</p>
      )}
    </div>
  )
}

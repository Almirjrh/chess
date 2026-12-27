import { useEffect, useState } from 'react'
import type { Game } from '../lib/db'
import { allMistakes, KIND_INFO, PHASE_NAME, type GameMistake, type GamePhase, type MistakeKind } from '../lib/mistakes'
import { dueReviews } from '../lib/puzzles'
import { formatDate } from '../lib/games'
import { CLASS_INFO } from '../lib/review'
import { useGamesStatus } from '../lib/analyzer'
import { navigate } from '../lib/router'

/** Quantas partidas recentes entram nas estatísticas. */
const RECENT = 20

const CLOCK_BUCKETS: { label: string; test: (s: number) => boolean }[] = [
  { label: 'Mais de 5 min', test: (s) => s > 300 },
  { label: '2 a 5 min', test: (s) => s > 120 && s <= 300 },
  { label: '1 a 2 min', test: (s) => s > 60 && s <= 120 },
  { label: 'Menos de 1 min', test: (s) => s <= 60 },
]

export function MistakesPage() {
  const status = useGamesStatus()
  const [data, setData] = useState<{ games: Game[]; mistakes: GameMistake[] } | null>(null)
  const [due, setDue] = useState(0)

  useEffect(() => {
    allMistakes().then(setData)
    dueReviews('game').then((d) => setDue(d.length))
  }, [status.version])

  if (!data) return <div className="page muted">Carregando…</div>

  const recentGames = data.games.slice(0, RECENT)
  const recentIds = new Set(recentGames.map((g) => g.id))
  const recent = data.mistakes.filter((m) => recentIds.has(m.gameId))
  const blunders = (games: Game[]) => {
    const ids = new Set(games.map((g) => g.id))
    const n = data.mistakes.filter((m) => ids.has(m.gameId) && m.cls === 'blunder').length
    return games.length ? n / games.length : null
  }
  const last10 = blunders(data.games.slice(0, 10))
  const prev10 = blunders(data.games.slice(10, 20))

  const byKind = count(recent, (m) => m.kind)
  const byPhase = count(recent, (m) => m.phase)
  const withClock = recent.filter((m) => m.clock !== null)
  const byClock = CLOCK_BUCKETS.map((b) => ({ label: b.label, n: withClock.filter((m) => b.test(m.clock!)).length }))

  return (
    <div className="page">
      <div className="row between">
        <h1>Meus erros</h1>
        <button className="btn ghost small" onClick={() => navigate('/partidas')}>
          ← Partidas
        </button>
      </div>

      {data.games.length === 0 ? (
        <div className="card center">
          <p className="muted">Nenhuma partida analisada ainda. O Stockfish analisa suas partidas enquanto o app está aberto.</p>
        </div>
      ) : (
        <>
          <section className="card">
            <div className="stat-row">
              <div>
                <span className="big-num neg">{last10?.toFixed(1) ?? '–'}</span>
                <span className="muted small">capivaradas por partida (últimas 10)</span>
              </div>
              {prev10 !== null && (
                <div>
                  <span className="big-num">{prev10.toFixed(1)}</span>
                  <span className="muted small">nas 10 anteriores</span>
                </div>
              )}
            </div>
            {last10 !== null && prev10 !== null && (
              <div className={`small ${last10 < prev10 ? 'pos' : last10 > prev10 ? 'neg' : 'muted'}`}>
                {last10 < prev10 ? '📉 Melhorando: menos capivaradas que antes.' : last10 > prev10 ? '📈 Mais capivaradas que antes.' : 'Igual ao período anterior.'}
              </div>
            )}
            <button className="btn primary" onClick={() => navigate('/erros/treino')} disabled={due === 0}>
              {due ? `Treinar erros pendentes (${due})` : 'Nenhum erro pendente para treinar'}
            </button>
          </section>

          <BarCard
            title="Tipo de erro"
            note={`Erros, capivaradas e oportunidades perdidas nas últimas ${recentGames.length} partidas`}
            rows={(Object.keys(KIND_INFO) as MistakeKind[]).map((k) => ({ label: `${KIND_INFO[k].icon} ${KIND_INFO[k].name}`, n: byKind[k] ?? 0 }))}
          />
          <BarCard
            title="Fase da partida"
            rows={(['opening', 'middlegame', 'endgame'] as GamePhase[]).map((p) => ({ label: PHASE_NAME[p], n: byPhase[p] ?? 0 }))}
          />
          {withClock.length > 0 && <BarCard title="Tempo no seu relógio na hora do erro" rows={byClock} />}

          <section className="card">
            <b>Erros recentes</b>
            <span className="muted tiny">Toque para treinar a posição</span>
            <div className="mistake-list">
              {data.mistakes.slice(0, 40).map((m) => (
                <button key={m.key} className="mistake-item" onClick={() => navigate(`/erro/${m.key}`)}>
                  <span className="theme-icon">{KIND_INFO[m.kind].icon}</span>
                  <span className="theme-text">
                    <b>
                      <span style={{ color: CLASS_INFO[m.cls].color }}>{m.playedSan}</span> → {m.bestSan}
                    </b>
                    <span className="muted small">
                      {KIND_INFO[m.kind].name} · vs {m.opponent} · {formatDate(m.endTime)} · lance {m.moveNo}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  )
}

function count<T, K extends string>(list: T[], key: (x: T) => K): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {}
  for (const x of list) out[key(x)] = (out[key(x)] ?? 0) + 1
  return out
}

function BarCard({ title, note, rows }: { title: string; note?: string; rows: { label: string; n: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.n))
  const total = rows.reduce((s, r) => s + r.n, 0)
  return (
    <section className="card">
      <b>{title}</b>
      {note && <span className="muted tiny">{note}</span>}
      {rows.map((r) => (
        <div key={r.label} className="bar-row">
          <span className="bar-label small">{r.label}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(r.n / max) * 100}%` }} />
          </span>
          <span className="bar-value small">
            {r.n}
            {total > 0 && <span className="muted tiny"> {Math.round((r.n / total) * 100)}%</span>}
          </span>
        </div>
      ))}
    </section>
  )
}

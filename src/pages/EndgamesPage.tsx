import { useEffect, useState } from 'react'
import { BOOK_ENDGAME_CHAPTERS, ENDGAMES, getEndgameStats, mastery, type EndgameStats } from '../lib/endgames'
import { db } from '../lib/db'
import { navigate } from '../lib/router'

export function EndgamesPage() {
  const [stats, setStats] = useState<EndgameStats>({})
  const [book, setBook] = useState<Record<string, { total: number; done: number }>>({})

  useEffect(() => {
    getEndgameStats().then(setStats)
    // Exercícios do livro de Finais (pacote privado), por capítulo
    void (async () => {
      const items = await db.bookItems.filter((b) => b.theme.startsWith('final')).toArray()
      const seen = new Set((await db.attempts.where('mode').equals('book').toArray()).map((a) => a.puzzleId))
      const out: Record<string, { total: number; done: number }> = {}
      for (const it of items) {
        out[it.theme] ??= { total: 0, done: 0 }
        out[it.theme].total++
        if (seen.has(`book:${it.id}`)) out[it.theme].done++
      }
      setBook(out)
    })()
  }, [])

  return (
    <div className="page">
      <h1>Finais</h1>
      <p className="muted small">
        Os finais básicos que todo jogador precisa saber, jogando contra o computador. Faça na ordem: cada um prepara o
        próximo. Três estrelas = sem erros, sem dicas e no número certo de lances.
      </p>

      <div className="theme-list">
        {ENDGAMES.map((e, i) => {
          const s = stats[e.key]
          const m = mastery(s)
          return (
            <button key={e.key} className="theme-item" onClick={() => navigate(`/final/${e.key}`)}>
              <span className="theme-icon">{e.icon}</span>
              <span className="theme-text">
                <b>
                  {i + 1}. {e.name}
                </b>
                <span className="muted small">{e.desc}</span>
                {s && (
                  <span className="progress small-bar">
                    <span className="progress-fill" style={{ width: `${Math.round(m * 100)}%`, display: 'block' }} />
                  </span>
                )}
              </span>
              <span className="theme-pct">
                {s ? '⭐'.repeat(s.best) || '—' : ''}
                {s && (
                  <span className="muted tiny">
                    {s.wins}/{s.tries}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>

      {Object.keys(book).length > 0 && (
        <>
          <h2>📚 Livro de Finais</h2>
          <p className="muted small">
            Posições do livro com a linha e o comentário do autor. Você joga com o lado que ganha (ou que segura o empate).
          </p>
          <div className="theme-list">
            {BOOK_ENDGAME_CHAPTERS.filter((c) => book[c.key]).map((c) => (
              <button key={c.key} className="theme-item" onClick={() => navigate(`/puzzle/book:${c.key}`)}>
                <span className="theme-icon">{c.icon}</span>
                <span className="theme-text">
                  <b>
                    Cap. {BOOK_ENDGAME_CHAPTERS.indexOf(c) + 1}. {c.name}
                  </b>
                  <span className="muted small">{book[c.key].total} posições</span>
                </span>
                <span className="theme-pct">
                  {book[c.key].done}/{book[c.key].total}
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      <p className="muted small center soon">
        Barra = domínio (média de estrelas das últimas 5 tentativas). O Plano do dia escolhe sozinho o próximo final a treinar.
      </p>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { COURSE_ORDER, LESSON_BY_ID, lessonsDone } from '../lib/course'
import { db } from '../lib/db'
import { navigate } from '../lib/router'

export function CoursePage() {
  const [done, setDone] = useState<Record<string, number>>({})
  const [bookCount, setBookCount] = useState(0)

  useEffect(() => {
    lessonsDone().then(setDone)
    db.bookItems.count().then(setBookCount)
  }, [])

  const total = COURSE_ORDER.length
  const finished = COURSE_ORDER.filter((id) => done[id]).length
  const next = COURSE_ORDER.find((id) => !done[id])

  return (
    <div className="page">
      <h1>Curso</h1>

      <section className="card">
        <div className="row between">
          <span className="muted">Progresso</span>
          <span>
            {finished}/{total} lições
          </span>
        </div>
        <div className="progress small-bar">
          <div className="progress-fill" style={{ width: `${(finished / total) * 100}%` }} />
        </div>
        <span className="muted small">
          Cada lição: explicação curta → exemplo guiado no tabuleiro → exercícios. Os erros voltam na revisão espaçada.
          {bookCount > 0 ? ` Pacote dos livros: ${bookCount} exercícios importados.` : ''}
        </span>
        {next && (
          <button className="btn primary" onClick={() => navigate(`/licao/${next}`)}>
            {finished ? 'Continuar' : 'Começar'}: {LESSON_BY_ID[next].title} →
          </button>
        )}
      </section>

      <div className="theme-list">
        {COURSE_ORDER.map((id, i) => {
          const l = LESSON_BY_ID[id]
          const isDone = !!done[id]
          return (
            <button
              key={id}
              className={`theme-item ${id === next ? 'highlight' : ''}`}
              onClick={() => navigate(`/licao/${id}`)}
            >
              <span className="theme-icon">{l.icon}</span>
              <span className="theme-text">
                <b>
                  {i + 1}. {l.title}
                </b>
                <span className="muted small">
                  {l.track === 'taticas' ? 'Táticas' : 'Finais'} · {l.summary}
                </span>
              </span>
              <span className="theme-pct">{isDone ? '✅' : ''}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

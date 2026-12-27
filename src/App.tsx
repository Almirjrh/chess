import { useEffect } from 'react'
import { useRoute, navigate } from './lib/router'
import { startAnalyzer, syncNow } from './lib/analyzer'
import { initNotifications } from './lib/notify'
import { HomePage } from './pages/HomePage'
import { TacticsPage } from './pages/TacticsPage'
import { PuzzlePage } from './pages/PuzzlePage'
import { AnalysisPage } from './pages/AnalysisPage'
import { SettingsPage } from './pages/SettingsPage'
import { GamesPage } from './pages/GamesPage'
import { GameReviewPage } from './pages/GameReviewPage'
import { LookPage } from './pages/LookPage'
import { PositionPage } from './pages/PositionPage'
import { MistakesPage } from './pages/MistakesPage'
import { MistakeTrainPage } from './pages/MistakeTrainPage'
import { EndgamesPage } from './pages/EndgamesPage'
import { EndgamePage } from './pages/EndgamePage'
import { CoursePage } from './pages/CoursePage'
import { LessonPage } from './pages/LessonPage'
import { ENDGAME_BY_KEY, type EndgameKey } from './lib/endgames'
import type { Color } from './lib/chess'

const TABS = [
  { path: '/', icon: '🏠', label: 'Início' },
  { path: '/taticas', icon: '🎯', label: 'Táticas' },
  { path: '/curso', icon: '📘', label: 'Curso' },
  { path: '/finais', icon: '♔', label: 'Finais' },
  { path: '/partidas', icon: '♟️', label: 'Partidas' },
  { path: '/config', icon: '⚙️', label: 'Config' },
]

export function App() {
  const { path, params } = useRoute()

  // A cada abertura: busca partidas novas no chess.com e analisa as que faltam
  useEffect(() => {
    startAnalyzer()
    void syncNow()
    void initNotifications()
  }, [])

  const lessonId = params.get('licao') ?? undefined
  let page
  if (path.startsWith('/puzzle/')) {
    const mode = path.slice('/puzzle/'.length)
    page = <PuzzlePage key={`${mode}:${lessonId}`} mode={mode} lessonId={lessonId} />
  } else if (path.startsWith('/partida/')) {
    const id = path.slice('/partida/'.length)
    const ply = params.get('ply')
    page = <GameReviewPage key={`${id}:${ply}`} id={id} initialPly={ply ? Number(ply) : undefined} />
  } else if (path === '/partidas') {
    page = <GamesPage />
  } else if (path === '/erros') {
    page = <MistakesPage />
  } else if (path === '/erros/treino') {
    page = <MistakeTrainPage key="fila" />
  } else if (path.startsWith('/erro/')) {
    const key = path.slice('/erro/'.length)
    page = <MistakeTrainPage key={key} mistakeKey={key} />
  } else if (path === '/posicao') {
    page = <PositionPage />
  } else if (path === '/olhar') {
    page = <LookPage />
  } else if (path === '/taticas') {
    page = <TacticsPage />
  } else if (path === '/finais') {
    page = <EndgamesPage />
  } else if (path.startsWith('/final/') && ENDGAME_BY_KEY[path.slice('/final/'.length) as EndgameKey]) {
    const key = path.slice('/final/'.length) as EndgameKey
    page = <EndgamePage key={`${key}:${lessonId}`} endgame={key} lessonId={lessonId} />
  } else if (path === '/curso') {
    page = <CoursePage />
  } else if (path.startsWith('/licao/')) {
    const id = path.slice('/licao/'.length)
    page = <LessonPage key={id} id={id} />
  } else if (path === '/analise') {
    const fen = params.get('fen') ?? undefined
    page = <AnalysisPage key={fen ?? 'start'} initialFen={fen} initialOrientation={(params.get('o') as Color) ?? undefined} />
  } else if (path === '/config') {
    page = <SettingsPage />
  } else {
    page = <HomePage />
  }

  const activeTab =
    path.startsWith('/puzzle/book:final')
      ? '/finais'
      : path.startsWith('/puzzle') || path === '/olhar' || path === '/posicao'
      ? '/taticas'
      : path.startsWith('/partida/') || path.startsWith('/erro')
        ? '/partidas'
        : path.startsWith('/final')
          ? '/finais'
          : path.startsWith('/licao')
            ? '/curso'
            : path

  return (
    <div className="app">
      <main>{page}</main>
      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.path} className={`tab ${activeTab === t.path ? 'active' : ''}`} onClick={() => navigate(t.path)}>
            <span className="tab-icon">{t.icon}</span>
            <span className="tab-label">{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

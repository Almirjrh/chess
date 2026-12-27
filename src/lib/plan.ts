// Plano do dia: checklist montado sozinho (~15–20 min) — revisões → erros das partidas → lição → táticas do tema
// mais fraco → 1 final. Cada item se marca sozinho conforme os exercícios são registrados.
import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'
import { db, getKV, setKV, type Attempt } from './db'
import { dueReviews, pickBookPuzzle, themeStats } from './puzzles'
import { THEME_BY_KEY } from './themes'
import { ENDGAME_BY_KEY, nextEndgame, type EndgameKey } from './endgames'
import { KIND_INFO, allMistakes } from './mistakes'
import { nextLesson, LESSON_BY_ID } from './course'

export type PlanKind = 'review' | 'mistakes' | 'lesson' | 'tactics' | 'endgame'

export interface PlanItem {
  kind: PlanKind
  title: string
  detail: string
  icon: string
  route: string
  target: number
  /** Minutos estimados */
  minutes: number
  theme?: string
  endgame?: EndgameKey
  lessonId?: string
}

export interface DayPlan {
  date: string
  created: number
  items: PlanItem[]
}

export interface ItemProgress {
  item: PlanItem
  done: number
  complete: boolean
}

export interface PlanStatus {
  plan: DayPlan
  items: ItemProgress[]
  complete: boolean
  doneCount: number
  minutesLeft: number
}

const DAY = 24 * 60 * 60 * 1000
const TARGET_MINUTES = 18

export function dateKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function startOfDay(d = new Date()) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x.getTime()
}

/** Tema mais fraco: pior aproveitamento nas táticas, com peso para os erros das partidas dos últimos 30 dias. */
export async function weakestTheme(): Promise<{ theme: string; reason: string }> {
  const stats = await themeStats()
  const score: Record<string, number> = {}
  const reasons: Record<string, string> = {}
  for (const [t, s] of Object.entries(stats)) {
    if (!THEME_BY_KEY[t] || s.total < 4) continue
    const pct = s.solved / s.total
    score[t] = (1 - pct) * 100
    reasons[t] = `${Math.round(pct * 100)}% de acerto`
  }
  try {
    const { mistakes } = await allMistakes()
    const since = Date.now() - 30 * DAY
    const counts: Record<string, number> = {}
    for (const m of mistakes) {
      const theme = KIND_INFO[m.kind].theme
      if (theme && m.endTime >= since) counts[theme] = (counts[theme] ?? 0) + 1
    }
    for (const [t, n] of Object.entries(counts)) {
      score[t] = (score[t] ?? 30) + n * 6
      reasons[t] = `${n} ${n === 1 ? 'erro' : 'erros'} nas suas partidas${reasons[t] ? ` · ${reasons[t]}` : ''}`
    }
  } catch {
    // sem partidas analisadas ainda
  }
  const ranked = Object.entries(score).sort((a, b) => b[1] - a[1])
  if (ranked.length) return { theme: ranked[0][0], reason: reasons[ranked[0][0]] }
  // Sem dados: começa pelos temas que mais decidem partidas nessa faixa
  const basics = ['hangingPiece', 'fork', 'mateIn1', 'pin', 'backRankMate', 'skewer', 'mateIn2']
  return { theme: basics[new Date().getDate() % basics.length], reason: 'tema básico do dia' }
}

/** Monta o plano de hoje (uma vez por dia; depois fica fixo). */
export async function getTodayPlan(): Promise<DayPlan> {
  const key = `plan:${dateKey()}`
  const saved = await getKV<DayPlan | null>(key, null)
  if (saved) return saved

  const items: PlanItem[] = []
  let minutes = 0
  const dueTactics = (await dueReviews('lichess')).length + (await dueReviews('book')).length
  if (dueTactics > 0) {
    const n = Math.min(dueTactics, 6)
    items.push({
      kind: 'review',
      title: 'Revisar táticas',
      detail: `${n} ${n === 1 ? 'exercício que você errou' : 'exercícios que você errou'}`,
      icon: '🔁',
      route: '/puzzle/review',
      target: n,
      minutes: n,
    })
    minutes += n
  }
  const dueGame = (await dueReviews('game')).length
  if (dueGame > 0) {
    const n = Math.min(dueGame, 4)
    items.push({
      kind: 'mistakes',
      title: 'Erros das suas partidas',
      detail: `${n} ${n === 1 ? 'posição' : 'posições'} onde você errou`,
      icon: '♟️',
      route: '/erros/treino',
      target: n,
      minutes: Math.ceil(n * 1.5),
    })
    minutes += Math.ceil(n * 1.5)
  }
  const lesson = await nextLesson()
  if (lesson && minutes <= 8) {
    items.push({
      kind: 'lesson',
      title: `Lição: ${lesson.title}`,
      detail: 'explicação, exemplo guiado e exercícios',
      icon: '📘',
      route: `/licao/${lesson.id}`,
      target: 1,
      minutes: 5,
      lessonId: lesson.id,
    })
    minutes += 5
  }
  const endgame = await nextEndgame()
  const endMinutes = 3
  const weak = await weakestTheme()
  const n = Math.max(4, Math.min(12, Math.round((TARGET_MINUTES - minutes - endMinutes) / 1.2)))
  const t = THEME_BY_KEY[weak.theme]
  // Exercícios do pacote dos livros ainda não feitos entram primeiro
  const fromBook = (await pickBookPuzzle(weak.theme)) !== null
  items.push({
    kind: 'tactics',
    title: `Táticas: ${t?.name ?? weak.theme}`,
    detail: `${n} exercícios · foco no ponto fraco (${weak.reason})`,
    icon: t?.icon ?? '🎯',
    route: `/puzzle/${fromBook ? 'book:' : ''}${weak.theme}`,
    target: n,
    minutes: Math.round(n * 1.2),
    theme: weak.theme,
  })
  const e = ENDGAME_BY_KEY[endgame]
  items.push({
    kind: 'endgame',
    title: `Final: ${e.name}`,
    detail: 'contra o computador',
    icon: e.icon,
    route: `/final/${endgame}`,
    target: 1,
    minutes: endMinutes,
    endgame,
  })

  const plan: DayPlan = { date: dateKey(), created: Date.now(), items }
  await setKV(key, plan)
  return plan
}

/** Conta quanto de cada item já foi feito hoje (pelos exercícios registrados). */
function progressOf(item: PlanItem, today: Attempt[], lessonsDone: Set<string>): number {
  switch (item.kind) {
    case 'review':
      return today.filter((a) => a.mode === 'review' && !a.puzzleId.startsWith('game:')).length
    case 'mistakes':
      return today.filter((a) => a.puzzleId.startsWith('game:')).length
    case 'lesson':
      return item.lessonId && lessonsDone.has(item.lessonId) ? 1 : 0
    case 'tactics':
      return today.filter((a) => (a.mode === 'rated' || a.mode === 'book') && a.themes.includes(item.theme ?? '')).length
    case 'endgame':
      return today.filter((a) => a.mode === 'endgame' && a.success).length
  }
}

export async function planStatus(): Promise<PlanStatus> {
  const plan = await getTodayPlan()
  const today = await db.attempts.where('date').aboveOrEqual(startOfDay()).toArray()
  const lessons = await getKV<Record<string, number>>('lessonsDone', {})
  const doneToday = new Set(
    Object.entries(lessons)
      .filter(([, at]) => at >= startOfDay())
      .map(([id]) => id),
  )
  const items = plan.items.map((item) => {
    const done = Math.min(item.target, progressOf(item, today, doneToday))
    return { item, done, complete: done >= item.target }
  })
  const complete = items.every((i) => i.complete)
  if (complete) await markDayDone(plan.date)
  const minutesLeft = items.reduce((m, i) => m + (i.complete ? 0 : Math.ceil(i.item.minutes * (1 - i.done / i.item.target))), 0)
  const status: PlanStatus = { plan, items, complete, doneCount: items.filter((i) => i.complete).length, minutesLeft }
  void saveNotifyState(status)
  return status
}

/** Plano de hoje, atualizado sozinho sempre que um exercício é registrado. */
export function usePlan(): PlanStatus | null {
  const [s, setS] = useState<PlanStatus | null>(null)
  useEffect(() => {
    const sub = liveQuery(() => Promise.all([db.attempts.count(), db.kv.get('lessonsDone')])).subscribe({
      next: () => void planStatus().then(setS),
    })
    return () => sub.unsubscribe()
  }, [])
  return s
}

// ---------- sequência e meta semanal ----------

/** Dias com o plano completo. */
async function planDays(): Promise<string[]> {
  return getKV<string[]>('planDays', [])
}

async function markDayDone(date: string) {
  const days = await planDays()
  if (days.includes(date)) return
  await setKV('planDays', [...days, date].slice(-400))
}

/**
 * Dias seguidos de treino até hoje (ou ontem, se hoje ainda não terminou).
 * Conta o dia com o plano completo; antes de o plano existir, valia qualquer exercício.
 */
export async function streakInfo(): Promise<{ streak: number; doneToday: boolean; since: string }> {
  const days = new Set(await planDays())
  const since = await getKV<string | null>('planSince', null)
  const sinceKey = since ?? dateKey()
  if (!since) await setKV('planSince', sinceKey)
  const old = new Set(
    (await db.attempts.where('date').below(new Date(sinceKey + 'T00:00:00').getTime()).toArray()).map((a) => dateKey(new Date(a.date))),
  )
  const counts = (k: string) => days.has(k) || (k < sinceKey && old.has(k))
  const d = new Date()
  const doneToday = counts(dateKey(d))
  if (!doneToday) d.setDate(d.getDate() - 1)
  let streak = 0
  while (counts(dateKey(d))) {
    streak++
    d.setDate(d.getDate() - 1)
  }
  return { streak, doneToday, since: sinceKey }
}

/** Semana atual (segunda a domingo): dias com plano completo e dias com algum treino. */
export async function weekInfo(): Promise<{ days: { key: string; label: string; state: 'done' | 'partial' | 'none' | 'future' }[]; done: number }> {
  const done = new Set(await planDays())
  const now = new Date()
  const monday = new Date(now)
  monday.setHours(0, 0, 0, 0)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  const attempts = await db.attempts.where('date').aboveOrEqual(monday.getTime()).toArray()
  const trained = new Set(attempts.map((a) => dateKey(new Date(a.date))))
  const labels = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D']
  const today = dateKey()
  const days = labels.map((label, i) => {
    const d = new Date(monday)
    d.setDate(monday.getDate() + i)
    const key = dateKey(d)
    const state: 'done' | 'partial' | 'none' | 'future' = done.has(key) ? 'done' : trained.has(key) ? 'partial' : key > today ? 'future' : 'none'
    return { key, label, state }
  })
  return { days, done: days.filter((d) => d.state === 'done').length }
}

/** Resumo do dia (para o cartão de "dia completo"). */
export async function daySummary() {
  const today = await db.attempts.where('date').aboveOrEqual(startOfDay()).toArray()
  const tactics = today.filter((a) => a.mode !== 'endgame' && a.mode !== 'lesson')
  const rated = today.filter((a) => a.mode === 'rated').sort((a, b) => a.date - b.date)
  const before = await db.attempts.where('mode').equals('rated').filter((a) => a.date < startOfDay()).last()
  const ratingDelta = rated.length ? rated[rated.length - 1].ratingAfter - (before?.ratingAfter ?? 800) : 0
  const minutes = Math.round(today.reduce((s, a) => s + (a.timeMs ?? 60000), 0) / 60000)
  return {
    exercises: tactics.length,
    solved: tactics.filter((a) => a.success).length,
    endgames: today.filter((a) => a.mode === 'endgame' && a.success).length,
    ratingDelta,
    minutes,
  }
}

// ---------- estado para as notificações ----------

/**
 * Resumo gravado no banco para o service worker montar a notificação sem abrir o app
 * (ele lê direto do IndexedDB quando chega o aviso do GitHub ou a sincronização periódica).
 */
export interface NotifyState {
  date: string
  complete: boolean
  remaining: string[]
  minutesLeft: number
  streak: number
  /** Último dia com o plano completo */
  lastDone: string | null
  weekDone: number
  weekGoal: number
  nextRoute: string
  updatedAt: number
}

async function saveNotifyState(s: PlanStatus) {
  const [{ streak, doneToday }, week, goal] = await Promise.all([streakInfo(), weekInfo(), getKV<number>('weeklyGoal', 5)])
  const days = await planDays()
  const state: NotifyState = {
    date: s.plan.date,
    complete: s.complete,
    remaining: s.items.filter((i) => !i.complete).map((i) => i.item.title),
    minutesLeft: s.minutesLeft,
    streak,
    lastDone: doneToday ? s.plan.date : (days[days.length - 1] ?? null),
    weekDone: week.done,
    weekGoal: goal,
    nextRoute: s.items.find((i) => !i.complete)?.item.route ?? '/',
    updatedAt: Date.now(),
  }
  await setKV('notifyState', state)
}

export function lessonTitle(id: string) {
  return LESSON_BY_ID[id]?.title ?? id
}

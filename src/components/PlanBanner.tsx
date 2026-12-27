// Faixa no alto dos treinos: mostra o item do Plano do dia correspondente e leva ao próximo quando ele termina.
import { usePlan, type PlanKind } from '../lib/plan'
import { navigate } from '../lib/router'

interface Props {
  kind: PlanKind
  /** Só mostra se o item do plano for deste tema / final / lição */
  theme?: string
  endgame?: string
  lessonId?: string
}

export function PlanBanner({ kind, theme, endgame, lessonId }: Props) {
  const plan = usePlan()
  if (!plan) return null
  const entry = plan.items.find(
    (i) =>
      i.item.kind === kind &&
      (!theme || i.item.theme === theme) &&
      (!endgame || i.item.endgame === endgame) &&
      (!lessonId || i.item.lessonId === lessonId),
  )
  if (!entry) return null
  const next = plan.items.find((i) => !i.complete)

  if (entry.complete) {
    return (
      <button className="plan-banner done" onClick={() => navigate(next ? next.item.route : '/')}>
        <span>✅ {entry.item.title}: feito!</span>
        <b>{plan.complete ? 'Plano completo 🎉' : `Próximo: ${next?.item.title} →`}</b>
      </button>
    )
  }
  return (
    <button className="plan-banner" onClick={() => navigate('/')}>
      <span>📋 Plano do dia · {entry.item.title}</span>
      <b>
        {entry.done}/{entry.item.target}
      </b>
    </button>
  )
}

import { formatEval, winPercent, type EngineLine } from '../lib/engine'
import type { Color } from '../lib/chess'

interface Props {
  line?: EngineLine
  orientation: Color
  hidden?: boolean
}

/** Barra vertical de avaliação: a parte branca cresce quando as brancas estão melhor. */
export function EvalBar({ line, orientation, hidden }: Props) {
  const white = line ? winPercent(line) : 50
  const label = hidden ? '' : formatEval(line)
  const whiteAhead = white >= 50
  return (
    <div className={`eval-bar ${orientation === 'black' ? 'flipped' : ''} ${hidden ? 'eval-hidden' : ''}`}>
      <div className="eval-white" style={{ height: `${hidden ? 50 : white}%` }} />
      {!hidden && <span className={`eval-label ${whiteAhead ? 'on-white' : 'on-black'}`}>{label}</span>}
    </div>
  )
}

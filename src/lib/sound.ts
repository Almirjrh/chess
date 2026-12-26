// Sons sintetizados (sem arquivos de áudio).
import { getSettings } from './settings'

let ctx: AudioContext | null = null

function audio(): AudioContext {
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  return ctx
}

// No celular o áudio só é liberado depois de um toque na tela
window.addEventListener(
  'pointerdown',
  () => {
    if (!getSettings().sound) return
    try {
      audio()
    } catch {
      // áudio indisponível — ignora
    }
  },
  { once: true, capture: true },
)

function beep(freq: number, duration: number, type: OscillatorType = 'sine', volume = 0.15) {
  if (!getSettings().sound) return
  try {
    const ac = audio()
    const osc = ac.createOscillator()
    const gain = ac.createGain()
    osc.type = type
    osc.frequency.value = freq
    gain.gain.setValueAtTime(volume, ac.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration)
    osc.connect(gain).connect(ac.destination)
    osc.start()
    osc.stop(ac.currentTime + duration)
  } catch {
    // áudio indisponível — ignora
  }
}

// ---------- peça batendo na madeira ----------

/** Modo de vibração da madeira: frequência (Hz), tempo de decaimento (s) e intensidade. */
type WoodMode = [freq: number, decay: number, amp: number]

// Peça pousando no tabuleiro: um "toc" seco e curto
const MOVE_MODES: WoodMode[] = [
  [170, 0.022, 0.45],
  [540, 0.018, 0.6],
  [1180, 0.011, 0.32],
  [2150, 0.006, 0.18],
  [3400, 0.0035, 0.1],
]
// Captura: batida mais forte e mais aguda
const CAPTURE_MODES: WoodMode[] = [
  [210, 0.024, 0.5],
  [660, 0.02, 0.7],
  [1450, 0.013, 0.45],
  [2700, 0.007, 0.28],
  [4100, 0.0045, 0.16],
]

/** Soma dos modos com uma pequena variação aleatória, para nenhuma batida soar idêntica. */
function addKnock(data: Float32Array, sr: number, modes: WoodMode[], offset: number, gain: number, noise: number) {
  const parts = modes.map(([f, decay, amp]) => ({
    w: 2 * Math.PI * f * (1 + (Math.random() - 0.5) * 0.08),
    decay,
    amp,
    phase: Math.random() * 2 * Math.PI,
  }))
  const start = Math.floor(offset * sr)
  let lp = 0
  for (let i = start; i < data.length; i++) {
    const t = (i - start) / sr
    let s = 0
    for (const p of parts) s += p.amp * Math.exp(-t / p.decay) * Math.sin(p.w * t + p.phase)
    // estalo do contato (ruído filtrado, bem curto)
    lp += 0.3 * (Math.random() * 2 - 1 - lp)
    s += noise * lp * Math.exp(-t / 0.003)
    s *= Math.min(1, t / 0.0006) // ataque suave, sem "pop"
    data[i] += gain * s
  }
}

function renderKnock(ac: AudioContext, capture: boolean): AudioBuffer {
  const sr = ac.sampleRate
  const buf = ac.createBuffer(1, Math.floor(sr * 0.2), sr)
  const data = buf.getChannelData(0)
  if (capture) {
    addKnock(data, sr, CAPTURE_MODES, 0, 1, 0.9)
    addKnock(data, sr, MOVE_MODES, 0.04, 0.35, 0.4) // a peça capturada saindo
  } else {
    addKnock(data, sr, MOVE_MODES, 0, 1, 0.6)
  }
  let peak = 0
  for (const v of data) peak = Math.max(peak, Math.abs(v))
  if (peak > 0) for (let i = 0; i < data.length; i++) data[i] *= 0.9 / peak
  return buf
}

const VARIANTS = 4
const knocks: { move: AudioBuffer[]; capture: AudioBuffer[] } = { move: [], capture: [] }

function knock(kind: 'move' | 'capture', volume: number) {
  if (!getSettings().sound) return
  try {
    const ac = audio()
    const list = knocks[kind]
    if (list.length < VARIANTS) list.push(renderKnock(ac, kind === 'capture'))
    const src = ac.createBufferSource()
    src.buffer = list[Math.floor(Math.random() * list.length)]
    const gain = ac.createGain()
    gain.gain.value = volume
    src.connect(gain).connect(ac.destination)
    src.start()
  } catch {
    // áudio indisponível — ignora
  }
}

export const sound = {
  move: () => knock('move', 0.7),
  capture: () => knock('capture', 0.85),
  success: () => {
    beep(660, 0.12)
    setTimeout(() => beep(880, 0.18), 110)
  },
  error: () => beep(160, 0.25, 'sawtooth', 0.1),
}

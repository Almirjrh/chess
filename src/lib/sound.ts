// Sons sintetizados (sem arquivos de áudio).
import { getSettings } from './settings'

let ctx: AudioContext | null = null

function beep(freq: number, duration: number, type: OscillatorType = 'sine', volume = 0.15) {
  if (!getSettings().sound) return
  try {
    ctx ??= new AudioContext()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.value = freq
    gain.gain.setValueAtTime(volume, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration)
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + duration)
  } catch {
    // áudio indisponível — ignora
  }
}

export const sound = {
  move: () => beep(420, 0.06, 'triangle', 0.2),
  capture: () => beep(260, 0.09, 'square', 0.12),
  success: () => {
    beep(660, 0.12)
    setTimeout(() => beep(880, 0.18), 110)
  },
  error: () => beep(160, 0.25, 'sawtooth', 0.1),
}

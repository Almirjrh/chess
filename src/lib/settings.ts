import { useEffect, useState } from 'react'
import { getKV, setKV } from './db'

export interface Settings {
  username: string
  analysisDepth: number
  coordinates: boolean
  sound: boolean
}

export const DEFAULT_SETTINGS: Settings = {
  username: 'exkabush',
  analysisDepth: 18,
  coordinates: true,
  sound: true,
}

let current: Settings = DEFAULT_SETTINGS
const subscribers = new Set<(s: Settings) => void>()
const loaded = getKV<Partial<Settings>>('settings', {}).then((s) => {
  current = { ...DEFAULT_SETTINGS, ...s }
  subscribers.forEach((fn) => fn(current))
})

/** Resolve quando as configurações salvas já foram carregadas. */
export const settingsReady: Promise<void> = loaded

export function getSettings(): Settings {
  return current
}

export async function updateSettings(patch: Partial<Settings>) {
  await loaded
  current = { ...current, ...patch }
  await setKV('settings', current)
  subscribers.forEach((fn) => fn(current))
}

export function useSettings(): Settings {
  const [s, setS] = useState(current)
  useEffect(() => {
    subscribers.add(setS)
    setS(current)
    return () => {
      subscribers.delete(setS)
    }
  }, [])
  return s
}

// Lembretes (notificações) sem servidor pago:
// 1) Push: o GitHub Actions (grátis) manda um aviso em horários fixos para a "inscrição" deste celular;
// 2) Reserva: sincronização periódica do Chrome (quando o Android permite).
// Em ambos, quem escreve a mensagem é o service worker (public/notify-sw.js), lendo o progresso salvo aqui.
import { getKV, setKV } from './db'
import { navigate } from './router'

/** Chave pública VAPID (a privada fica só nos segredos do GitHub). */
export const VAPID_PUBLIC_KEY = 'BMgzl1B1GoR-3R0-QGP_fv-JbzYaLyysnWHeuBCDH72fQkKt-AABzMgx4ex4josoSuPgdi-MGehXfwgPpzlByOg'
const TAG = 'skabush-lembrete'

export type NotifyState = 'unsupported' | 'denied' | 'off' | 'ready'

export function notifySupported(): boolean {
  return 'serviceWorker' in navigator && 'Notification' in window && 'PushManager' in window
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  const reg = await Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 4000)),
  ])
  return reg
}

export async function notifySetupState(): Promise<NotifyState> {
  if (!notifySupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission !== 'granted') return 'off'
  const reg = await registration()
  const sub = await reg?.pushManager.getSubscription()
  return sub ? 'ready' : 'off'
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

/** Sincronização periódica (Chrome Android com o app instalado). Falha em silêncio se não houver. */
async function registerPeriodic(reg: ServiceWorkerRegistration) {
  try {
    const status = await navigator.permissions.query({ name: 'periodic-background-sync' as PermissionName })
    if (status.state !== 'granted') return
    const ps = (reg as ServiceWorkerRegistration & { periodicSync?: { register(tag: string, o: { minInterval: number }): Promise<void> } })
      .periodicSync
    await ps?.register(TAG, { minInterval: 6 * 60 * 60 * 1000 })
  } catch {
    // sem suporte
  }
}

/** Pede permissão, inscreve no push e devolve o código da inscrição (para colocar no GitHub). */
export async function enableNotifications(): Promise<string> {
  if (!notifySupported()) throw new Error('Este navegador não suporta notificações.')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('Permissão negada. Libere as notificações do app nas configurações do Android.')
  const reg = await registration()
  if (!reg) throw new Error('O app precisa estar instalado (e aberto pelo ícone) para receber lembretes.')
  await registerPeriodic(reg)
  let sub = await reg.pushManager.getSubscription()
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) })
  const code = JSON.stringify(sub.toJSON())
  await setKV('pushSubscription', code)
  return code
}

export async function subscriptionCode(): Promise<string | null> {
  const reg = await registration()
  const sub = await reg?.pushManager.getSubscription()
  return sub ? JSON.stringify(sub.toJSON()) : null
}

/** O código atual é diferente do que foi enviado ao GitHub? (o Chrome às vezes troca a inscrição) */
export async function subscriptionChanged(): Promise<boolean> {
  const code = await subscriptionCode()
  const sent = await getKV<string | null>('pushSubscriptionSent', null)
  return !!code && code !== sent
}

export async function markSubscriptionSent() {
  const code = await subscriptionCode()
  if (code) await setKV('pushSubscriptionSent', code)
}

/** Mostra uma notificação de teste montada pelo service worker (mesmo caminho dos lembretes reais). */
export async function testNotification() {
  const reg = await registration()
  if (!reg?.active) throw new Error('Service worker não está ativo. Abra o app pelo ícone instalado.')
  reg.active.postMessage({ type: 'notify-test' })
}

/** Ao abrir o app: limpa lembretes já vistos, renova a sincronização periódica e atende cliques nas notificações. */
export async function initNotifications() {
  if (!('serviceWorker' in navigator)) return
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    if (e.data?.type === 'navigate' && typeof e.data.route === 'string') navigate(e.data.route)
  })
  const reg = await registration()
  if (!reg) return
  try {
    const list = await reg.getNotifications({ tag: TAG })
    list.forEach((n) => n.close())
  } catch {
    // ignora
  }
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') await registerPeriodic(reg)
}

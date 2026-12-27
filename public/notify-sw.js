// Lembretes do Skabush Chess (carregado pelo service worker do app).
// O aviso chega pelo push (GitHub Actions, em horários fixos) ou pela sincronização periódica do Chrome;
// a mensagem é montada aqui mesmo, lendo o progresso salvo no IndexedDB do aparelho.

const DB_NAME = 'xadrez-treino'
const TAG = 'skabush-lembrete'

function openDb() {
  return new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME)
    // Banco ainda não existe (app nunca aberto): não cria nada
    req.onupgradeneeded = () => req.transaction.abort()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
  })
}

function reqToPromise(req) {
  return new Promise((resolve) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(undefined)
  })
}

async function kvGet(db, key) {
  if (!db.objectStoreNames.contains('kv')) return undefined
  const row = await reqToPromise(db.transaction('kv').objectStore('kv').get(key))
  return row ? row.value : undefined
}

async function kvPut(db, key, value) {
  if (!db.objectStoreNames.contains('kv')) return
  const tx = db.transaction('kv', 'readwrite')
  tx.objectStore('kv').put({ key, value })
  await new Promise((r) => (tx.oncomplete = tx.onerror = r))
}

async function dueCount(db) {
  if (!db.objectStoreNames.contains('reviews')) return 0
  const index = db.transaction('reviews').objectStore('reviews').index('due')
  return (await reqToPromise(index.count(IDBKeyRange.upperBound(Date.now())))) || 0
}

function dateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Monta a notificação do momento. `slot`: morning | evening | test */
async function compose(slot) {
  const db = await openDb()
  const now = new Date()
  const today = dateKey(now)
  const y = new Date(now)
  y.setDate(y.getDate() - 1)
  const yesterday = dateKey(y)
  const st = db ? await kvGet(db, 'notifyState') : undefined
  const due = db ? await dueCount(db) : 0
  const log = (db && (await kvGet(db, 'notifyLog'))) || {}
  const already = log.date === today && (log.slots || []).includes(slot)

  const planToday = st && st.date === today
  const doneToday = planToday && st.complete
  const alive = st && (st.lastDone === today || st.lastDone === yesterday)
  const streak = alive ? st.streak : 0
  const weekText =
    now.getDay() === 0 && st ? ` Semana: ${st.weekDone}/${st.weekGoal} dias${st.weekDone >= st.weekGoal ? ' ✅' : ''}.` : ''
  const route = planToday ? st.nextRoute : '/'

  let title
  let body
  let silent = false
  if (doneToday) {
    title = '✅ Treino de hoje feito!'
    body = `🔥 ${streak} ${streak === 1 ? 'dia seguido' : 'dias seguidos'}.${weekText} Até amanhã!`
    silent = true
  } else if (slot === 'evening') {
    const left = planToday && st.remaining.length ? `Faltam ~${Math.max(3, st.minutesLeft)} min: ${st.remaining.join(' · ')}.` : ''
    if (streak > 0) {
      title = `🔥 Não perca a sequência de ${streak} ${streak === 1 ? 'dia' : 'dias'}!`
      body = left || 'O plano de hoje leva uns 15 minutos. Toque para começar.'
    } else {
      title = '♟️ Ainda dá tempo de treinar hoje'
      body = left || '15 minutos por dia levam você aos 1000 nas Rápidas. Toque para começar.'
    }
    body += weekText
  } else {
    title = slot === 'test' ? '🔔 Lembretes funcionando!' : '☀️ Bom dia! Seu treino de hoje (~15 min)'
    if (planToday && st.remaining.length) body = `Plano: ${st.remaining.join(' · ')}.`
    else body = `${due > 0 ? `${due} ${due === 1 ? 'revisão esperando' : 'revisões esperando'} · ` : ''}táticas do seu ponto fraco e 1 final.`
    if (streak > 0) body += ` 🔥 ${streak} ${streak === 1 ? 'dia seguido' : 'dias seguidos'}.`
  }

  if (db && slot !== 'test') {
    const slots = log.date === today ? log.slots || [] : []
    await kvPut(db, 'notifyLog', { date: today, slots: [...new Set([...slots, slot])] })
  }
  if (db) db.close()
  return { title, body, silent, route, already, doneToday }
}

async function show(slot) {
  const n = await compose(slot)
  await self.registration.showNotification(n.title, {
    body: n.body,
    tag: TAG,
    renotify: !n.already && !n.silent,
    silent: n.silent,
    icon: 'icons/icon-192.png',
    badge: 'icons/badge-96.png',
    data: { route: n.route },
  })
}

self.addEventListener('push', (event) => {
  let slot = 'morning'
  try {
    slot = (event.data && event.data.json().slot) || slot
  } catch {
    // aviso sem conteúdo: usa o padrão
  }
  event.waitUntil(show(slot))
})

// Sincronização periódica do Chrome (reserva, sem servidor): só avisa se ainda não avisou nesse horário
self.addEventListener('periodicsync', (event) => {
  if (event.tag !== TAG) return
  event.waitUntil(
    (async () => {
      const hour = new Date().getHours()
      const slot = hour >= 8 && hour < 12 ? 'morning' : hour >= 18 && hour < 22 ? 'evening' : null
      if (!slot) return
      const n = await compose(slot)
      if (n.already || n.doneToday) return
      await show(slot)
    })(),
  )
})

// Teste a partir da tela de Configurações
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'notify-test') event.waitUntil(show('test'))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const route = (event.notification.data && event.notification.data.route) || '/'
  const url = `${self.registration.scope}#${route}`
  event.waitUntil(
    (async () => {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of list) {
        if (client.url.startsWith(self.registration.scope)) {
          await client.focus()
          client.postMessage({ type: 'navigate', route })
          return
        }
      }
      await self.clients.openWindow(url)
    })(),
  )
})

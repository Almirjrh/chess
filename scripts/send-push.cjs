// Envia o aviso de lembrete para os celulares inscritos (rodado pelo GitHub Actions: .github/workflows/lembretes.yml).
// O aviso leva só o horário (manhã/noite/teste); a mensagem é montada no celular com o progresso do dia.
// Segredos do repositório: VAPID_PRIVATE_KEY e PUSH_SUBSCRIPTIONS (código copiado do app, um ou uma lista).
const webpush = require('web-push')

const PUBLIC_KEY = 'BMgzl1B1GoR-3R0-QGP_fv-JbzYaLyysnWHeuBCDH72fQkKt-AABzMgx4ex4josoSuPgdi-MGehXfwgPpzlByOg'

async function main() {
  const privateKey = (process.env.VAPID_PRIVATE_KEY || '').trim()
  const raw = (process.env.PUSH_SUBSCRIPTIONS || '').trim()
  if (!privateKey || !raw) {
    console.log('Lembretes ainda não configurados (faltam os segredos VAPID_PRIVATE_KEY e PUSH_SUBSCRIPTIONS).')
    return
  }
  const parsed = JSON.parse(raw)
  const subs = Array.isArray(parsed) ? parsed : [parsed]
  // Horário de Brasília (UTC−3): antes das 14h = manhã
  const slot = process.env.SLOT || (new Date().getUTCHours() < 17 ? 'morning' : 'evening')

  webpush.setVapidDetails('https://almirjrh.github.io/chess/', PUBLIC_KEY, privateKey)
  let failed = 0
  for (const sub of subs) {
    try {
      const r = await webpush.sendNotification(sub, JSON.stringify({ slot }), { TTL: 4 * 60 * 60, urgency: 'high' })
      console.log(`Aviso "${slot}" enviado (${r.statusCode}).`)
    } catch (e) {
      failed++
      if (e.statusCode === 404 || e.statusCode === 410) {
        console.error('A inscrição expirou: abra o app, vá em Config › Lembretes e envie o novo código.')
      } else {
        console.error(`Falha ao enviar (${e.statusCode ?? '?'}): ${e.body ?? e.message}`)
      }
    }
  }
  // Falha visível no GitHub (e e-mail de aviso) quando nenhum celular recebeu
  if (failed === subs.length) process.exit(1)
}

main()

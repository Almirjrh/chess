// Nomes e explicações curtas dos temas táticos (chaves do Lichess).
export interface ThemeInfo {
  key: string
  name: string
  desc: string
  icon: string
}

export const THEMES: ThemeInfo[] = [
  { key: 'hangingPiece', name: 'Peça solta', icon: '🎁', desc: 'Uma peça sem defesa pode ser capturada de graça.' },
  { key: 'fork', name: 'Garfo', icon: '🍴', desc: 'Uma peça ataca duas ou mais ao mesmo tempo.' },
  { key: 'pin', name: 'Cravada', icon: '📌', desc: 'A peça atacada não pode sair sem expor uma peça mais valiosa atrás dela.' },
  { key: 'skewer', name: 'Espeto', icon: '🍢', desc: 'Ataque a uma peça valiosa que, ao sair, deixa outra atrás dela ser capturada.' },
  { key: 'discoveredAttack', name: 'Ataque descoberto', icon: '🎭', desc: 'Uma peça sai do caminho e revela o ataque de outra peça de longo alcance.' },
  { key: 'doubleCheck', name: 'Xeque duplo', icon: '⚡', desc: 'Duas peças dão xeque ao mesmo tempo: o Rei é obrigado a se mover.' },
  { key: 'mateIn1', name: 'Mate em 1', icon: '1️⃣', desc: 'Encontre o xeque-mate em um lance.' },
  { key: 'mateIn2', name: 'Mate em 2', icon: '2️⃣', desc: 'Encontre o xeque-mate em dois lances.' },
  { key: 'mateIn3', name: 'Mate em 3', icon: '3️⃣', desc: 'Encontre o xeque-mate em três lances.' },
  { key: 'backRankMate', name: 'Mate no corredor', icon: '🧱', desc: 'O Rei preso atrás dos próprios peões leva mate na última fileira.' },
  { key: 'smotheredMate', name: 'Mate de Philidor', icon: '🐴', desc: 'O Cavalo dá mate num Rei cercado pelas próprias peças.' },
  { key: 'deflection', name: 'Deflexão', icon: '↪️', desc: 'Force uma peça defensora a abandonar a sua função.' },
  { key: 'attraction', name: 'Isca (atração)', icon: '🧲', desc: 'Atraia uma peça inimiga para uma casa onde ela sofrerá uma tática.' },
  { key: 'capturingDefender', name: 'Eliminar o defensor', icon: '🛡️', desc: 'Capture a peça que defende o alvo.' },
  { key: 'trappedPiece', name: 'Peça presa', icon: '🪤', desc: 'A peça inimiga não tem casas para fugir e será capturada.' },
  { key: 'xRayAttack', name: 'Raio X', icon: '🔦', desc: 'Uma peça ataca ou defende através de outra.' },
  { key: 'intermezzo', name: 'Lance intermediário', icon: '⏸️', desc: 'Antes de recapturar, um lance mais forte (zwischenzug).' },
  { key: 'clearance', name: 'Desobstrução', icon: '🧹', desc: 'Libere uma casa ou linha para outra peça agir.' },
  { key: 'defensiveMove', name: 'Defesa', icon: '🏰', desc: 'Encontre o lance que evita a perda de material ou o mate.' },
  { key: 'promotion', name: 'Promoção', icon: '👑', desc: 'Leve o peão até a última fileira.' },
]

export const THEME_BY_KEY: Record<string, ThemeInfo> = Object.fromEntries(THEMES.map((t) => [t.key, t]))

export function themeName(key: string): string {
  return THEME_BY_KEY[key]?.name ?? key
}

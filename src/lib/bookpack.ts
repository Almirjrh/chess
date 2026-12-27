// Pacote privado dos livros: arquivo gerado no PC (scripts/build_book_pack.py), importado direto no celular.
// O conteúdo fica só no IndexedDB do aparelho — nunca no repositório nem no backup.
import { Chess } from 'chess.js'
import { db, type BookItem } from './db'
import { playUci } from './chess'

interface PackFile {
  app: string
  version: number
  items: BookItem[]
}

/** Importa (substituindo o pacote anterior) e devolve quantos exercícios entraram. */
export async function importBookPack(file: File): Promise<number> {
  let data: PackFile
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new Error('Arquivo inválido.')
  }
  if (data?.app !== 'skabush-livros' || !Array.isArray(data.items)) throw new Error('Este arquivo não é um pacote dos livros do Skabush.')
  // Só entra o que for jogável: posição válida e solução com lances legais
  const valid = data.items.filter((it) => {
    try {
      const c = new Chess(it.fen)
      return it.moves.length > 0 && it.moves.every((m) => playUci(c, m))
    } catch {
      return false
    }
  })
  if (!valid.length) throw new Error('Nenhum exercício válido no pacote.')
  await db.transaction('rw', db.bookItems, async () => {
    await db.bookItems.clear()
    await db.bookItems.bulkPut(valid)
  })
  return valid.length
}

export async function bookPackInfo(): Promise<{ count: number; books: string[] }> {
  const items = await db.bookItems.toArray()
  return { count: items.length, books: [...new Set(items.map((i) => i.book))] }
}

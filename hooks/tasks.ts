import type { Task } from '../types'

// Frases que indican una tarea pendiente. "después" y "luego" solos dan demasiado ruido.
const PENDING = /\b(pendiente|pendientes|más tarde|para después|queda por|quedó pendiente|dejamos para|siguiente paso)\b/i

// Frases que confirman que algo ya quedó hecho.
const DONE = /\b(listo|hecho|completad[oa]s?|terminad[oa]s?|resuelto)\b/i

const MAX_LENGTH = 160

function clip(text: string): string {
  return text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH)}…` : text
}

// Parte un texto en frases, sin las viñetas.
export function sentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?])\s+/)
    .map(part => part.replace(/^\s*([-*]|\d+\.)\s+/, '').trim())
    .filter(part => part !== '')
}

export function pendingIn(text: string): string[] {
  return sentences(text).filter(part => PENDING.test(part)).map(clip)
}

export function doneIn(text: string): string[] {
  return sentences(text).filter(part => DONE.test(part)).map(clip)
}

// Palabras de más de tres letras, sin acentos, para comparar frases.
function words(text: string): Set<string> {
  const plain = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  return new Set(plain.split(/\W+/).filter(word => word.length > 3))
}

// Índice de la tarea pendiente que mejor coincide con la frase, o -1 si ninguna coincide lo bastante.
export function matchTask(tasks: Task[], text: string): number {
  const target = words(text)
  const open = tasks.map((task, index) => ({ task, index })).filter(item => !item.task.done)

  let best = -1
  let bestScore = 0
  for (const { task, index } of open) {
    let score = 0
    for (const word of words(task.text)) if (target.has(word)) score += 1
    if (score > bestScore) {
      bestScore = score
      best = index
    }
  }

  // Con una sola palabra en común basta si es la única pendiente; si no, hacen falta dos.
  if (bestScore >= 2 || (bestScore >= 1 && open.length === 1)) return best
  return -1
}

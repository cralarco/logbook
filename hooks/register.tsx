import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Explanation, Focus, Task } from '../types'
import { doneIn, matchTask, pendingIn } from './tasks'

const PANE = 'explicaciones'
const TASKS_PANE = 'tareas'

// El cambio de etiqueta descarta lo que una versión anterior guardó.
const items = atom({ plugin: 'explicaciones', key: 'items' } as const, [], {
  shape: 'explanations-1',
})

const focusState = atom({ plugin: 'explicaciones', key: 'focus' } as const, { goal: '', last: '' } as Focus, {
  shape: 'focus-1',
})

const tasksState = atom({ plugin: 'explicaciones', key: 'tasks' } as const, [] as Task[], {
  shape: 'tasks-1',
})

// En el panel solo queda la prosa: cada bloque de código se reemplaza por una marca.
export function prose(text: string): string {
  return text.replace(/```[\s\S]*?(```|$)/g, '[código en el chat]').trim()
}

type Kind = 'title' | 'item' | 'warning' | 'success' | 'text'

// Clasifica una línea por su inicio: títulos, viñetas, advertencias y confirmaciones.
export function kindOf(raw: string): Kind {
  if (/^\s*#{1,6}\s/.test(raw)) return 'title'
  if (/^\s*([-*]|\d+\.)\s+/.test(raw)) return 'item'
  if (/^\s*(⚠|Advertencia|Cuidado|Atención|Importante)/i.test(raw)) return 'warning'
  if (/^\s*(✔|✓|Listo|Hecho)/.test(raw)) return 'success'
  return 'text'
}

type Piece = { text: string; bold?: boolean; code?: boolean }

// Parte una línea en trozos: **negrita** y `código` en línea.
export function pieces(line: string): Piece[] {
  return line
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/)
    .filter(part => part !== '')
    .map(part => {
      if (part.startsWith('**') && part.endsWith('**')) return { text: part.slice(2, -2), bold: true }
      if (part.startsWith('`') && part.endsWith('`')) return { text: part.slice(1, -1), code: true }
      return { text: part }
    })
}

// Registra las pendientes del texto y marca como hechas las tareas que el texto confirma.
async function scanTasks($: EngineInterface, text: string, from: string): Promise<void> {
  const open = pendingIn(text)
  for (const [index, task] of open.entries()) {
    await update($, tasksState, list => {
      if (list.some(known => known.text === task)) return list
      const next: Task = { id: `${from}:${index}`, text: task, done: false }
      return [...list, next].slice(-50)
    })
  }

  for (const finished of doneIn(text)) {
    await update($, tasksState, list => {
      const at = matchTask(list, finished)
      if (at < 0) return list
      return list.map((task, index) => (index === at ? { ...task, done: true } : task))
    })
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'explicaciones',
      description: 'Abre el panel de explicaciones',
    })
    await $.command.register({
      name: 'tareas',
      description: 'Abre el panel de tareas',
    })
    void $.ui.open({ id: PANE, title: 'Explicaciones' })
    void $.ui.open({ id: TASKS_PANE, title: 'Tareas' })

    return next(e)
  })

  on('command.run', { command: 'explicaciones' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Explicaciones' })

    return { text: 'Panel de explicaciones abierto.' }
  })

  on('command.run', { command: 'tareas' }, async $ => {
    await $.ui.open({ id: TASKS_PANE, title: 'Tareas' })

    return { text: 'Panel de tareas abierto.' }
  })

  // Guarda el primer pedido como objetivo y el último como foco actual.
  on('prompt.submit', async ($, e, next) => {
    const text = e.text.trim()
    if (e.command || text === '') return next(e)

    const short = text.length > 300 ? `${text.slice(0, 300)}…` : text
    await update($, focusState, prev => ({
      goal: prev.goal || short,
      last: short,
    }))
    await scanTasks($, text, 'prompt')

    return next(e)
  })

  // Cada bloque de la respuesta del modelo llega como una fila propia, en orden.
  on('session.append', async ($, e, next) => {
    const stored = await next(e)

    if (e.door !== 'response' || e.agentId !== undefined) return stored
    if (e.message.role !== 'assistant') return stored

    const content = e.message.content as string | { type: string; text?: string }[]
    const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : content

    for (const [index, block] of blocks.entries()) {
      if (block.type !== 'text' || !block.text?.trim()) continue

      const explanation: Explanation = {
        id: `${e.uuid}:${index}`,
        text: prose(block.text),
      }
      if (explanation.text === '') continue

      await update($, items, list => [...list, explanation].slice(-200))
      await scanTasks($, block.text, e.uuid)
    }

    return stored
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const list = await read($, items)
    const focus = await read($, focusState)
    const recentTasks = [...(await read($, tasksState))].filter(task => !task.done).reverse().slice(0, 5)

    if (list.length === 0) {
      return (
        <Box flexDirection="column">
          <Text dimColor>Aún no hay explicaciones.</Text>
        </Box>
      )
    }

    // Una línea del texto, con su color y estilo según el tipo de línea.
    const line = (raw: string) => {
      const kind = kindOf(raw)
      const body = raw.replace(/^\s*(#{1,6}\s+|[-*]\s+|\d+\.\s+)/, '')
      const color = kind === 'title' ? 'claude' : kind === 'warning' ? 'warning' : kind === 'success' ? 'success' : undefined

      return (
        <Text color={color} bold={kind === 'title'}>
          {kind === 'item' ? <Text color="claude">{'• '}</Text> : null}
          {pieces(body).map(part => (
            <Text
              color={part.code ? 'suggestion' : undefined}
              bold={part.bold || kind === 'title'}
            >
              {part.text}
            </Text>
          ))}
        </Text>
      )
    }

    return (
      <Box flexDirection="column">
        <Box flexDirection="column" borderStyle="round" borderColor="claude" paddingX={1} marginBottom={1}>
          <Text color="claude" bold>Objetivo de la sesión</Text>
          <Text>{focus.goal || 'Aún no hay pedidos.'}</Text>
          {focus.last && focus.last !== focus.goal ? (
            <Text color="subtle">{`Último pedido: ${focus.last}`}</Text>
          ) : null}
        </Box>
        <Box flexDirection="column" borderStyle="round" borderColor="inactive" paddingX={1} marginBottom={1}>
          <Text color="subtle">Tareas pendientes</Text>
          {recentTasks.length > 0 ? (
            recentTasks.map(task => <Text color="warning">{`○ ${task.text}`}</Text>)
          ) : (
            <Text dimColor>Sin tareas pendientes. Escribe "pendiente" o "más tarde" para registrar una.</Text>
          )}
        </Box>
        <Text color="claude" bold>{`● Explicaciones (${list.length})`}</Text>
        {[...list].reverse().map((item, index) => (
          <Button
            key={item.id}
            plain
            onPress={() => $.ui.scroll({ to: { requestId: item.id.split(':')[0] ?? item.id } })}
          >
            <Box
              flexDirection="column"
              borderStyle="round"
              borderColor={index === 0 ? 'claude' : 'inactive'}
              paddingX={1}
              marginTop={1}
            >
              <Text color={index === 0 ? 'claude' : 'subtle'} bold={index === 0}>
                {index === 0 ? `#${list.length} · más reciente` : `#${list.length - index}`}
              </Text>
              {item.text
                .split('\n')
                .map(raw => (raw.trim() === '' ? <Text> </Text> : line(raw)))}
            </Box>
          </Button>
        ))}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: TASKS_PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const list = await read($, tasksState)

    if (list.length === 0) {
      return (
        <Box flexDirection="column">
          <Text dimColor>Aún no hay tareas. Escribe "pendiente" o "más tarde" para registrar una.</Text>
        </Box>
      )
    }

    const done = list.filter(task => task.done).length
    const filled = Math.round((done / list.length) * 10)
    const bar = '█'.repeat(filled) + '░'.repeat(10 - filled)

    // Primero las pendientes, la más reciente arriba; luego las hechas.
    const open = list.filter(task => !task.done).reverse()
    const finished = list.filter(task => task.done).reverse()
    const shown = [...open, ...finished].slice(0, 8)
    const hidden = list.length - shown.length

    return (
      <Box flexDirection="column" borderStyle="round" borderColor="claude" paddingX={1}>
        <Text color="claude" bold>{`Tareas · ${done} de ${list.length} hechas`}</Text>
        <Text color="success">{bar}</Text>
        {shown.map(task =>
          task.done ? (
            <Text color="success" strikethrough>{`✔ ${task.text}`}</Text>
          ) : (
            <Text color="warning">{`○ ${task.text}`}</Text>
          ),
        )}
        {hidden > 0 ? <Text color="subtle">{`+${hidden} más`}</Text> : null}
      </Box>
    )
  })
}

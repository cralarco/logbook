import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Explanation, Focus, Task } from '../types'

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
  shape: 'tasks-3',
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

// Pide al modelo una redacción clara y medible; si no responde, queda el texto original.
async function refineTask($: EngineInterface, raw: string): Promise<string> {
  const result = await $.model.complete({
    model: 'claude-haiku-5-5',
    system:
      'Reescribe la tarea en español en una sola frase breve, concisa y medible: verbo en infinitivo, objeto concreto y criterio de terminado en pocas palabras. Máximo 60 caracteres. Ejemplo: "Persistir sesiones en base de datos; sobreviven a reinicios". Responde solo con la frase, sin comillas ni explicaciones.',
    prompt: raw,
  })
  if (!result.isAnswered) return raw

  const text = result.text.trim()
  return text === '' ? raw : text.slice(0, 80)
}

const number = (n: number) => String(n).padStart(2, '0')

export const register: Register = (on, options) => {
  // Icono de las pestañas: configurable; por defecto, el glifo de Claude.
  const icon = typeof options.icon === 'string' && options.icon.trim() !== '' ? options.icon.trim() : '✻'
  const BITACORA = `${icon} Bitácora`
  const TAREAS = `${icon} Tareas`

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'bitacora',
      description: 'Abre el panel de la bitácora',
    })
    await $.command.register({
      name: 'tareas',
      description: 'Agrega una tarea (/tareas <texto>) o marca una como hecha (/tareas hecha <número>)',
    })
    void $.ui.open({ id: PANE, title: BITACORA })
    void $.ui.open({ id: TASKS_PANE, title: TAREAS })

    return next(e)
  })

  on('command.run', { command: 'bitacora' }, async $ => {
    await $.ui.open({ id: PANE, title: BITACORA })

    return { text: 'Panel de la bitácora abierto.' }
  })

  on('command.run', { command: 'tareas' }, async ($, e) => {
    const arg = e.args.trim()
    await $.ui.open({ id: TASKS_PANE, title: TAREAS })

    if (arg === '') {
      return { text: 'Panel de tareas abierto. Usa /tareas <texto> para agregar una, o /tareas hecha <número> para completarla.' }
    }

    const finished = /^hecha\s+(\d+)$/i.exec(arg)
    if (finished) {
      const at = Number(finished[1]) - 1
      const list = await read($, tasksState)
      if (at < 0 || at >= list.length) return { text: `No existe la tarea ${number(at + 1)}.` }

      await update($, tasksState, current =>
        current.map((task, index) => (index === at ? { ...task, done: true } : task)),
      )
      return { text: `Tarea ${number(at + 1)} marcada como hecha.` }
    }

    const id = arg.toLowerCase()
    const list = await read($, tasksState)
    if (list.some(task => task.id === id)) return { text: 'Esa tarea ya está en la lista.' }

    const text = await refineTask($, arg)
    await update($, tasksState, current => [...current, { id, text, done: false }].slice(-50))

    return { text: `Tarea ${number(list.length + 1)} agregada: ${text}` }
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
    }

    return stored
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const list = await read($, items)
    const focus = await read($, focusState)
    const recentTasks = (await read($, tasksState))
      .map((task, index) => ({ task, number: index + 1 }))
      .filter(item => !item.task.done)
      .slice(-5)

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
            recentTasks.map(({ task, number: n }) => <Text color="warning">{`○ ${number(n)}. ${task.text}`}</Text>)
          ) : (
            <Text dimColor>Sin tareas pendientes. Agrega una con /tareas &lt;texto&gt;.</Text>
          )}
        </Box>
        <Text color="claude" bold>{`● Bitácora (${list.length})`}</Text>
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
          <Text dimColor>Aún no hay tareas. Agrega una con /tareas &lt;texto&gt;.</Text>
        </Box>
      )
    }

    const done = list.filter(task => task.done).length
    const filled = Math.round((done / list.length) * 10)
    const bar = '█'.repeat(filled) + '░'.repeat(10 - filled)

    // Lista numerada en orden de creación: el número no cambia al completar una tarea.
    const numbered = list.map((task, index) => ({ task, number: index + 1 }))
    const shown = numbered.slice(-15)
    const hidden = list.length - shown.length

    return (
      <Box flexDirection="column" borderStyle="round" borderColor="claude" paddingX={1}>
        <Text color="claude" bold>{`Tareas · ${done} de ${list.length} hechas`}</Text>
        <Text color="success">{bar}</Text>
        {shown.map(({ task, number: n }) =>
          task.done ? (
            <Text color="success" strikethrough>{`✔ ${number(n)}. ${task.text}`}</Text>
          ) : (
            <Text color="warning">{`○ ${number(n)}. ${task.text}`}</Text>
          ),
        )}
        {hidden > 0 ? <Text color="subtle">{`+${hidden} más`}</Text> : null}
      </Box>
    )
  })
}

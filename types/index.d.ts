export type Explanation = { id: string; text: string }

// goal: el primer pedido de la sesión; last: el más reciente.
export type Focus = { goal: string; last: string }

// Una tarea detectada en el texto de la sesión; `from` es la fila donde apareció.
export type Task = { id: string; text: string; done: boolean }

declare module 'claude-code' {
  interface PluginState {
    explicaciones: {
      items: Shaped<Explanation[]>
      focus: Shaped<Focus>
      tasks: Shaped<Task[]>
    }
  }
}

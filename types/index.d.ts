export type Explanation = { id: string; text: string }

// goal: el primer pedido de la sesión; last: el más reciente.
export type Focus = { goal: string; last: string }

declare module 'claude-code' {
  interface PluginState {
    explicaciones: { items: Shaped<Explanation[]>; focus: Shaped<Focus> }
  }
}

# explicaciones

Mod para Claude Code que muestra, en un panel junto al chat, las explicaciones de Claude en el orden en que aparecen. Los bloques de código no se muestran en el panel: se reemplazan por la marca `[código en el chat]`, así puedes leer la explicación sin hacer scroll entre bloques.

## Uso

- Al iniciar la sesión, el panel se abre solo.
- Para abrirlo de nuevo, escribe `/explicaciones`.

## Desarrollo

- `.claude-plugin/plugin.json`: manifiesto.
- `hooks/register.tsx`: captura cada bloque de texto de la respuesta del modelo (`session.append`) y dibuja el panel (`ui.render`).
- `types/index.d.ts`: contrato del estado guardado en la sesión.

Validar: `claude plugin validate <carpeta del mod>`.

# Bitácora (mod explicaciones)

Mod para Claude Code que muestra la bitácora de la sesión junto al chat: el objetivo, las tareas pendientes y las explicaciones de Claude en el orden en que aparecen. Los bloques de código no se muestran en el panel: se reemplazan por la marca `[código en el chat]`, así puedes leer la explicación sin hacer scroll entre bloques.

## Uso

- Al iniciar la sesión se abren dos paneles: **Bitácora** y **Tareas**.
- `/bitacora` vuelve a abrir el panel de la bitácora.
- `/tareas` abre el panel de tareas.
- `/tareas <texto>` agrega una tarea. Claude la reescribe de forma breve y medible.
- `/tareas hecha <número>` marca la tarea con ese número como hecha, por ejemplo `/tareas hecha 3`.

Los números de las tareas son su posición en la lista y no cambian al completar una, así que puedes abordarlas en cualquier orden.

## Costo

El mod tiene un costo pequeño, pero es el más bajo posible:

- Mostrar los paneles, registrar explicaciones y registrar el objetivo **no hace llamadas al modelo**.
- Solo cuando agregas una tarea con `/tareas <texto>`, el mod hace **una llamada corta** a `claude-haiku-5-5` para redactarla. Esa llamada usa pocos tokens y no depende del modelo de tu sesión.
- Si la llamada falla, la tarea se guarda con el texto que escribiste.

Así que el costo crece solo con el número de tareas que agregas, y es el de Haiku, el modelo más económico de la familia.

## Desarrollo

- `.claude-plugin/plugin.json`: manifiesto y opción `icon` para el icono de las pestañas.
- `hooks/register.tsx`: comandos, captura de explicaciones y pintado de los paneles.
- `types/index.d.ts`: contrato del estado guardado en la sesión.

Validar: `claude plugin validate <carpeta del mod>`.

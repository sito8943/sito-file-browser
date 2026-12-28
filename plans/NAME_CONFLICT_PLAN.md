# Name Conflict Plan (elegir qué hacer si el nombre ya existe)

Plan creado el 28 de diciembre de 2026 para la 0.29.0. **Las 4 fases están implementadas**
(`conflict.rs`, `trash.rs`, `sftp/conflict.rs`, `ConflictDialog`). Falta probar los servidores con uno real. Se apoya en
`SFTP_SAFE_TRANSFER_PLAN.md`, ya implementado.

## Objetivo

Al pegar o arrastrar algo cuyo nombre ya existe en el destino, preguntar: **reemplazar, omitir o conservar
ambos**. Hoy siempre se conservan ambos ("x copy", o "x (2)" por SFTP).

Regla de seguridad: **nunca se pierde el elemento reemplazado sin que el usuario lo sepa.** En local va a la
Papelera. En un servidor no hay Papelera, así que el diálogo avisa de que es permanente.

## Comportamiento

- Se pregunta **antes de empezar**, con todos los conflictos ya conocidos. La copia no se para a mitad.
- Un diálogo por conflicto con nombre, tamaño y fecha de los dos elementos, y una casilla "Apply to all"
  cuando quedan más. Orden de botones: Skip, Replace, Keep both (por defecto, Enter).
- Escape o cerrar cancela toda la operación: no se copia nada y lo cortado deja de estar cortado.
- Sin conflictos no aparece nada: igual que hoy.
- Copiar un elemento en su propia carpeta no pregunta: crea "x copy", como hoy.
- Dos orígenes con el mismo nombre (posible desde la búsqueda): se conservan ambos.
- Al mover, lo omitido sigue en su sitio y deja de estar cortado. El aviso final cuenta lo omitido aparte: "8 moved,
  2 skipped". No es un fallo.

## Reemplazar carpetas

Reemplazar una carpeta la **sustituye entera**, no mezcla contenidos, y el diálogo lo dice. Mezclar queda
fuera: exige decidir archivo por archivo y poder deshacerlo.

**Nunca se ofrece Replace** cuando perdería el origen. El backend también lo rechaza:

- El origen y el destino son el mismo elemento (se compara por identidad, no por texto: `is_same_item`).
- El destino existente **contiene** al origen. Ejemplo: mover `/a/b/b` a `/a`; reemplazar `/a/b` mandaría a
  la Papelera la carpeta que contiene lo que se está moviendo.

## Fuera de alcance

- Mezclar carpetas, y "reemplazar si es más nuevo".
- Descomprimir, comprimir y restaurar de la Papelera: siguen conservando ambos.
- Recordar la elección entre operaciones.

## Fases

Un commit por fase, en este orden.

### Fase 1: Backend local

1. `enum OnConflict { KeepBoth, Replace, Fail }` (serde camelCase) en `copy_entry_core` y
   `move_entry_core`. Sin valor: `KeepBoth`. Omitir es cosa del frontend: no envía ese elemento.
2. `find_name_conflicts(sources, dest_dir)`: por cada conflicto, origen, existente, tipo, tamaño y fecha de
   ambos, y `canReplace`. Usa `name_is_taken`, así que un enlace roto cuenta. No calcula el tamaño de las
   carpetas: puede tardar mucho.
3. Orden de Replace, para que un fallo nunca deje sin ninguno de los dos:
   1. copiar completo al temporal (`Staging`);
   2. mandar el existente a la Papelera;
   3. renombrar el temporal al nombre definitivo;
   4. si el paso 3 falla, sacar el existente de la Papelera.
4. Mover en el mismo disco: igual, sin el paso 1. El origen se renombra después de vaciar el nombre.
5. Si el volumen no tiene Papelera (algunos discos de red), error claro y todo intacto. No borrar.
6. Si aparece un conflicto entre la pregunta y la copia, `KeepBoth`: lo más seguro.
7. Devolver `{ dest, replacedInTrash }` en vez de solo la ruta. Actualizar `api.ts`, `FileSystemManager`,
   `useTransferBatch` y el historial.

**Riesgo principal:** hay que saber **qué nombre tiene el elemento en la Papelera**. Si ya había otro igual,
macOS lo renombra. El crate `trash` descarta esa ruta (pasa `None` en `resultingItemURL`) y
`record_trash_origin` guarda solo el nombre original. En macOS, llamar a `trashItemAtURL` con
`objc2-foundation`, que ya es dependencia (falta la feature `NSFileManager`), y guardar la ruta real. En
Windows y Linux, si no se puede saber, Replace funciona pero deshacer no restaura: decirlo en el aviso.

Esto corrige además un fallo actual: deshacer un borrado no encuentra el elemento, o puede restaurar otro, si
había uno con el mismo nombre en la Papelera.

### Fase 2: Diálogo y flujo

1. `ConflictDialog` según las reglas 14.2: `Dialog` + `DialogHeader` + `DialogActions`, carga diferida y
   `closeOnBackdropClick={false}`.
2. `ConflictProvider` con `resolveConflicts(conflicts): Promise<Resolution[] | null>`, como
   `ConfirmProvider`. `null` = cancelado.
3. `transferItems` (`useFileOperations.ts`) pregunta antes de `runTransfers`, así cubre pegar y arrastrar.
   Con "confirmar al arrastrar" activo, primero esa confirmación y después los conflictos.
4. Buscar conflictos en un servidor puede tardar: indicador tras 500 ms. Si la búsqueda falla, mostrar el
   error y no copiar.
5. (Pasa a la Fase 4) Replace se colorea como acción destructiva solo en servidores, con el texto "This can't be undone".
6. Foco en Keep both, nombres largos con ajuste de línea, y todos los textos en `lang/en.ts`.
7. `useUsage`: contar qué opción se elige, sin nombres ni rutas.

### Fase 3: Deshacer y rehacer

- Deshacer un Replace: quitar lo copiado (o devolver lo movido) y **después** restaurar el reemplazado desde
  su ruta real en la Papelera.
- Rehacer: repetir con la misma elección, guardando la nueva ruta de la Papelera.
- Si la Papelera se vació, avisar de que el elemento reemplazado ya no se puede recuperar, y deshacer el
  resto.
- (Pasa a la Fase 4) Un Replace en un servidor no entra en el historial.

### Fase 4: Servidores y `sfb`

1. SFTP: copiar al temporal, renombrar el existente a `.sfb-replaced-<uuid>`, poner el nuevo en su sitio y
   entonces borrar el apartado. Si falla, devolver el existente a su nombre. Un enlace se borra como enlace.
2. Descargar sobre un archivo local usa la Papelera, como en local.
3. Las dos protecciones de Replace, por ruta normalizada (`remote_parts`). Un enlace en la ruta puede
   engañar a esa comparación: resolver antes las dos con `canonicalize` del servidor.
4. `sfb copy` y `sfb move`: `--on-conflict keep-both|replace|fail`. Por defecto `keep-both`, como hoy. `replace`
   usa la Papelera, así que no necesita `--force`.

## Tests

Automáticos (Rust), en carpeta temporal propia y con una Papelera simulada, nunca la real:

- `KeepBoth` se comporta igual que hoy.
- Replace de archivo, carpeta, enlace y enlace roto: queda el nuevo, y el anterior en la Papelera.
- Archivo sobre carpeta y carpeta sobre archivo.
- Replace rechazado: mismo elemento, distinta letra mayúscula, y destino que contiene al origen.
- Fallo al copiar, al mandar a la Papelera y al renombrar: el existente y el origen siguen intactos.
- Cancelar durante Replace: nada cambia.
- `Fail` no modifica nada.

A mano (no hay runner de JS): pegar y arrastrar con 1 y con 10 conflictos; "Apply to all"; Escape; mover con
omitidos (nada queda cortado); deshacer y rehacer cada opción; un disco externo; un servidor en una carpeta de
prueba; teclado y nombres largos.

## Verificación (la ejecuta el desarrollador)

```sh
cargo test -q --manifest-path src-tauri/Cargo.toml
npm run lint 2>&1 | tail -40
npm run format:check
npm run build 2>&1 | tail -40
```

## Al terminar

Actualizar `PROJECT_CONTEXT.md` (diálogo, `OnConflict`) y mover este plan a `plans/done/`.

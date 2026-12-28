# Safe Copy Plan (copiar y mover sin perder nada)

Plan creado el 27 de diciembre de 2026. **Hecho:** fases 1 a 5 publicadas en la 0.28.0 y probadas en
la app y por SFTP. Lo pendiente para servidores siguió en `SFTP_SAFE_TRANSFER_PLAN.md` (0.29.0).

## Objetivo

Copiar, mover y listar debe ser seguro: nunca recursión infinita, nunca enlaces convertidos en
copias, nunca metadatos perdidos ni restos a medias. Y una copia larga se puede cancelar.

Los fallos salen de comparar nuestro código con
[rustyfiles](https://github.com/gelenmedya/rustyfiles) (MIT). Están vistos **leyendo el código, sin
reproducir**: cada fase empieza con un test que falle.

## Fallos a corregir

| #   | Fallo                                                                       | Dónde                                                         | Efecto                                                                                                     |
| --- | --------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | Pegar no comprueba "carpeta dentro de sí misma" (arrastrar sí)              | `copy_entry_core` (`fs.rs`), `paste` (`useFileOperations.ts`) | Copiar una carpeta, abrirla y pegar anida copias hasta agotar la longitud de ruta. `sfb` usa el mismo core |
| 2   | Cortar y pegar en la misma carpeta                                          | `move_entry_core`                                             | Renombra a "x copy" en vez de no hacer nada                                                                |
| 3   | La copia recursiva sigue los enlaces simbólicos                             | `copy_dir_with_progress`                                      | Enlace → copia completa; un ciclo recursa; un enlace roto aborta a mitad                                   |
| 4   | Las carpetas copiadas pierden etiquetas, fechas y permisos                  | igual                                                         | Solo se hace `create_dir_all`                                                                              |
| 5   | Un error deja la copia a medias en el destino                               | `copy_with_progress`                                          | Restos con el nombre definitivo                                                                            |
| 6   | Un enlace roto cuenta como nombre libre                                     | `unique_dest` (`exists()` sigue enlaces)                      | Se puede escribir a través del enlace o reemplazarlo                                                       |
| 7   | Mover trata cualquier error de `rename` como "otro volumen"                 | `move_entry_core`                                             | Un error de permisos lanza una copia + borrado                                                             |
| 8   | Los enlaces rotos no se listan                                              | `build_dir_entry`                                             | No se ven ni se pueden borrar                                                                              |
| 9   | El refresco se reinicia con cada evento                                     | `useDirectoryContents.ts`                                     | Una carpeta que cambia sin parar puede no refrescarse nunca                                                |
| 10  | El tamaño de carpeta cruza discos y entra en carpetas de nube sin descargar | `index.rs`                                                    | Recorridos enormes; puede forzar descargas de listados                                                     |

## Fuera de alcance

- Elegir reemplazar / omitir / conservar ambos: siguiente versión, encima de este motor.
- Pausa, límite de velocidad, verificación y reanudar tras un cierre inesperado.
- Cancelar transferencias SFTP (el guard de la Fase 1 sí las cubre).
- Soltar el lock de SQLite durante el recorrido de tamaños: el watcher puede escribir a la vez y
  dejaría tamaños viejos; necesita su propio diseño.

## Fases

Un commit por fase. Las fases 1, 4 y 5 son independientes; la 3 depende de la 2.

### Fase 1: Guards en el core (fallos 1, 2, 6, 7)

En `src-tauri/src/filesystem/fs.rs`, para que cubra GUI y CLI:

1. `ensure_not_inside(src, dest_dir)`: sube por los ancestros de `dest_dir` canonicalizado y compara
   `(dev, ino)` con `src` en Unix (resiste mayúsculas y enlaces); en Windows, rutas canónicas. Hasta
   la Fase 2 la copia sigue los enlaces, así que un enlace a una carpeta cuenta como esa carpeta;
   después se copia el enlace y deja de aplicar. Mover un enlace con `rename` no lo sigue.
   Devuelve el marcador `COPY_INTO_SELF`, como ya se hace con `ACCESS_DENIED`.
2. `move_entry_core`: si el padre de `source` ya es `dest_dir`, devuelve `source` sin tocar nada.
3. `unique_dest`: `symlink_metadata` en lugar de `exists()`. Lo comparte `archive.rs`. Lo mismo en
   `unique_local` (`sftp.rs`), para las descargas.
4. Copia + borrado solo si `rename` falla con `ErrorKind::CrossesDevices`. Otro error se devuelve.
5. `sftp::transfer`: el mismo guard cuando origen y destino son la misma conexión, por ruta
   normalizada, antes de crear la carpeta.
6. Frontend: traducir `COPY_INTO_SELF` en `lang/en.ts`; `paste` no registra en el historial un
   movimiento con `from === to` ni lo anuncia como movido.

**Criterio:** pegar una carpeta en sí misma o en una descendiente da un error claro y no crea nada.

### Fase 2: Motor de copia (fallos 3, 4, 5)

Módulo nuevo `src-tauri/src/filesystem/copy.rs`; `fs.rs` conserva los comandos y adaptadores.

1. **Copia a un nombre temporal** oculto junto al destino (`.sfb-partial-<uuid>`) y renombrado final
   sin sobrescribir (`renamex_np` + `RENAME_EXCL` en macOS; si el volumen no lo soporta, comprobar y
   renombrar). Si falla o se cancela, se borra solo el temporal, que es nuestro. Si el nombre se
   ocupó mientras tanto, se pide otro a `unique_dest`.
2. **macOS:** `copyfile()` de `libc` (ya es dependencia) con `COPYFILE_ALL | COPYFILE_RECURSIVE |
COPYFILE_CLONE | COPYFILE_NOFOLLOW_SRC`. Conserva enlaces, xattrs (etiquetas, cuarentena), ACL,
   fechas y permisos, y clona en APFS.
   - Un error en el callback devuelve `COPYFILE_QUIT` y guarda ruta + errno. Con `CONTINUE` se
     saltaría el archivo y un movimiento borraría el original sin copia completa.
   - Excepción: errores de `COPYFILE_COPY_XATTR` continúan (exFAT no los guarda).
   - Un clon no emite progreso de datos: sumar el tamaño del archivo en `COPYFILE_RECURSE_FILE` +
     `COPYFILE_FINISH`, sin contar dos veces lo ya informado.
   - El callback es `extern "C"`: no puede entrar en pánico. El estado se libera con un guard `Drop`.
3. **Windows y Linux:** recorrido propio con `symlink_metadata`: recrea enlaces, copia archivos con
   `fs::copy` y aplica permisos y fechas a las carpetas **después** de su contenido. Crear enlaces en
   Windows puede exigir privilegios: error claro, nunca seguir el enlace.
4. `entry_total_bytes` no sigue un enlace en la raíz.
5. **Mover entre volúmenes:** el original se borra solo tras el renombrado final correcto.

**Criterio:** una carpeta con enlaces (válido, roto, cíclico) y etiquetas se copia idéntica.

**Aprendido al implementarla** (macOS, comprobado con sondas):

- Con `COPYFILE_CLONE`, `copyfile` protege cada carpeta antes de llenarla y crea los enlaces después
  de cerrarla. Una carpeta de solo lectura fallaba y una con enlaces perdía su fecha. Por eso las
  carpetas se mantienen escribibles y sus atributos se aplican al final, de dentro afuera.
- Un archivo bloqueado (`uchg`) o una regla ACL "deny delete" (la de `~/Documents`) impide también
  renombrar la copia temporal: se levanta en la copia y se repone tras el renombrado.
- `copyfile` esperaría para siempre al abrir un FIFO: sockets, FIFOs y dispositivos dan error.
- Copiar a una carpeta de destino que no existe ahora falla, igual que mover.
- La parte de Windows de `copy/portable.rs` no se ha compilado: aquí solo se prueba en macOS.

### Fase 3: Cancelar

1. Rust: estado gestionado `id → AtomicBool`; `copy_entry` y `move_entry` reciben `operationId` y
   existe `cancel_transfer(id)`. La entrada se quita con un guard `Drop`. El callback consulta el
   flag y devuelve `COPYFILE_QUIT`; el resultado es el marcador `CANCELLED`.
2. `api.ts` → `FileSystemManager` → `useFileOperations`: `cancel()` para el elemento en curso y el
   resto del lote. Lo ya terminado se queda y entra en el historial. Cancelar no es un fallo: no
   abre el diálogo de errores.
3. `StatusBar`: botón cancelar (primitiva existente, con borde, `aria-label` en `lang/en.ts`), solo
   en operaciones locales cancelables. Tras pulsarlo queda deshabilitado hasta la respuesta.
4. Si el corte llega cuando el renombrado final ya ocurrió, cuenta como terminado.

**Criterio:** cancelar una copia grande no deja restos y conserva el original.

**Al implementarla:** el id es del lote, no de cada elemento, y vive en
`src-tauri/src/filesystem/transfers.rs`. Pegar y arrastrar comparten ahora `useTransferBatch`. Lo que
un movimiento cancelado no llegó a mover sigue cortado, para poder pegar otra vez. En Windows y Linux
la cancelación espera al archivo en curso.

### Fase 4: Listado y refresco (fallos 8, 9)

1. `build_dir_entry`: si `metadata` falla y es un enlace, usar `symlink_metadata`. Añadir
   `is_symlink` a `DirMetadata` y a su tipo en `api.ts`. Revisar que miniatura, abrir, Propiedades y
   papelera toleren un enlace roto.
2. `useDirectoryContents`: espera máxima `DIRECTORY_WATCH_MAX_WAIT_MS` (750) junto al debounce de
   150 ms.
3. No lanzar otro refresco con uno en curso: marcar "pendiente" y repetir al acabar. Sin esto, en
   una carpeta lenta cada lectura nueva invalida la anterior (`refreshRevisionRef`) y sigue sin
   refrescar. Un cambio de carpeta no espera.

**Criterio:** con archivos creándose sin parar, la lista se actualiza y la selección se mantiene.

**Al implementarla:** el campo es `is_broken_link` y no `is_symlink`, porque es lo único que usa la
interfaz y no cuesta una lectura extra por archivo normal. Renombrar sobre el nombre de un enlace roto
lo sobrescribía: ahora da error. La búsqueda se reiniciaba con cada refresco; ahora también espera a
la que está en curso.

### Fase 5: Límites del tamaño de carpeta (fallo 10)

1. `index_subtree` y `resync_dir` reciben el `dev` de la carpeta y no entran en otro disco.
2. **Saltar `/System/Volumes/Data` al recorrer desde `/`:** comprobado con `stat` en el Mac de
   desarrollo, `/Users` y `/System/Volumes/Data/Users` son el mismo inodo y comparten `st_dev` con
   `/`. El límite de disco no lo corta y se cuenta dos veces. Si se abre esa ruta directamente, sí
   se recorre.
3. Saltar carpetas con el flag `SF_DATALESS` (`0x4000_0000`): cuentan como vacías.
4. Los tamaños guardados usan las reglas viejas: vaciar el índice una vez con `PRAGMA user_version`.

**Criterio:** el tamaño de `/` no incluye otros discos montados en
`/Volumes` ni cuenta Data dos veces, y el de una carpeta normal no cambia.

**Al implementarla:** los límites están en `src-tauri/src/filesystem/size_limits.rs` y también se
aplican a `dir_size_core` (CLI, limpieza y almacenamiento). Un disco medido por separado se guarda sin
carpeta padre, para que sus cambios no se sumen a las carpetas de arriba.

## Tests (Rust, `#[cfg(test)]`, en carpeta temporal propia)

- Copiar a sí misma, a una descendiente y a través de un enlace: error y nada creado.
- `/a/foo` a `/a/foobar`: permitido (no comparar por prefijo de texto).
- Mover a la misma carpeta: sin cambios.
- Enlace válido, roto y cíclico: siguen siendo enlaces con el mismo destino.
- Permisos y fecha de carpeta conservados; xattr conservado (macOS).
- Archivo ilegible dentro de la carpeta: error, sin restos, original intacto.
- Cancelar desde el progreso: `CANCELLED`, sin restos.
- `unique_dest` con un enlace roto que ocupa el nombre.
- `build_dir_entry` con un enlace roto.

No hay runner de tests de JS: las fases 3 y 4 necesitan prueba manual.

## Verificación (la ejecuta el desarrollador)

```sh
cargo test -q --manifest-path src-tauri/Cargo.toml
npm run lint 2>&1 | tail -40
npm run format:check
npm run build 2>&1 | tail -40
```

A mano: copiar una carpeta con etiquetas del Finder; copiar y mover a un USB exFAT y a un SMB;
cancelar una copia grande **entre discos** (dentro de APFS el clon es casi instantáneo); deshacer y
rehacer; `sfb` copiando una carpeta en sí misma.

## Riesgos

- **`unsafe` de `copyfile`:** aislado en `copy.rs`, con API segura hacia fuera.
- **Cierre a mitad:** queda un `.sfb-partial-*` oculto. No se borra solo al arrancar: podría ser de
  otra ventana o de `sfb`.
- **setuid/setgid:** un clon no los conserva (documentado en `man copyfile`). Aceptado.
- **Licencia:** se reimplementa la idea. Si se porta código literal, conservar el aviso MIT.

## Al terminar

Actualizar `PROJECT_CONTEXT.md` (módulo `copy.rs`, cancelación) y mover este plan a `plans/done/`.

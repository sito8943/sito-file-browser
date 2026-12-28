# SFTP Safe Transfer Plan (copias por servidor tan seguras como las locales)

Plan creado el 28 de diciembre de 2026 para la 0.29.0. **Fases 1 a 4 implementadas en la rama `0.29.0`**;
sin probar en un servidor real: cancelar una descarga y la mejora de velocidad. Cierra lo que `done/SAFE_COPY_PLAN.md`
dejó pendiente. Va antes que `NAME_CONFLICT_PLAN.md`, que se apoya en la Fase 1.

## Objetivo

Copiar o mover con un servidor debe cumplir lo mismo que en local: los enlaces no se siguen, un fallo
no deja restos con el nombre definitivo y una transferencia larga se puede cancelar.

## Fallos a corregir

Vistos **leyendo el código, sin reproducir**. Todos en `src-tauri/src/filesystem/sftp.rs`, salvo el 5.

1. **Los enlaces se siguen.** `upload` usa `std::fs::metadata`; `download_tree` y `remote_copy` usan
   `metadata` (`stat`). Un enlace a una carpeta se copia entero y un ciclo se repite hasta que el
   sistema corta la ruta: puede llenar el disco del destino.
2. **Un fallo deja restos.** Los tres escriben directamente con el nombre definitivo.
3. **No se pueden cancelar.** `copy_entry` y `move_entry` (`fs.rs`) pasan a `sftp::transfer` antes de
   crear el `CancelFlag`, e `isCancellable` (`useTransferBatch/utils.ts`) oculta el botón.
4. **Los nombres del servidor no se validan.** `russh-sftp` solo descarta `.` y `..`. Un nombre como
   `../../x` acabaría en `local.join(...)` y escribiría fuera de la carpeta de destino. Solo lo haría
   un servidor malicioso, pero el arreglo es pequeño.
5. **`sfb` muestra `COPY_INTO_SELF`** en vez de un mensaje legible (`emit_err`, `bin/sfb.rs`).

## Decisiones

- **Un enlace se copia como enlace, con el mismo destino**, igual que en local. Uno que apunta fuera de
  lo copiado quedará roto en el otro equipo. Se avisa al terminar (Fase 1) en vez de seguirlo.
- **Un servidor que no permite crear enlaces da un error claro**; no se copia el contenido en su lugar.
- **Mover borra el origen solo cuando la copia completa ya tiene su nombre definitivo.**

## Fuera de alcance

- Conservar fechas y permisos por SFTP.
- Reanudar una transferencia cortada, y cancelar un borrado en el servidor.
- Unificar los nombres repetidos: " copy" en local, " (2)" por SFTP.

## Fases

Un commit por fase. La 2 depende de la 1. La 3 y la 4 son independientes.

### Fase 1: Enlaces y nombres (fallos 1 y 4)

1. `upload`: `symlink_metadata`; si es un enlace, `read_link` y `sftp.symlink`.
2. `download_tree`: `symlink_metadata`; si es un enlace, `sftp.read_link` y enlace local. En Windows
   crear enlaces pide permisos: ahí, error claro.
3. `remote_copy`: igual, entre las dos sesiones.
4. `remote_tree_size`: `symlink_metadata`, para que el total del progreso coincida con lo copiado.
5. Sockets, tuberías y dispositivos: el mismo error que en local (`SPECIAL_FILE_ERROR`).
6. `safe_child_name(name)`: rechaza vacío, `.`, `..`, `/`, `\` (en Windows) y NUL. Se usa en cada nombre
   que viene de un servidor: al descargar, al copiar a otro servidor y en la caché de vistas previas.
7. Al descargar, crear sin aceptar algo que ya exista: `create_dir` en vez de `create_dir_all` y
   `create_new` en vez de `create`. Así un servidor no puede enviar un enlace y luego escribir a través
   de él.
8. Aviso al terminar si algún enlace copiado apunta fuera de lo copiado: "2 links point outside this
   folder and may not work there". El backend devuelve el número; el texto va en `lang/en.ts`.

**Riesgo principal:** OpenSSH interpreta al revés los dos argumentos de `SSH_FXP_SYMLINK` respecto al
estándar, y `russh-sftp` los envía en orden `linkpath`, `targetpath`. **Solución:** antes del primer
enlace de cada transferencia se crea y se borra uno de prueba, y se mira cuál de los dos nombres quedó
como enlace (`detect_link_order`, `sftp/links.rs`). Sirve para cualquier servidor. Los tests usan el
`sftp-server` de OpenSSH instalado en la máquina, sin red.

**Criterio:** una carpeta con un enlace, un enlace roto y un ciclo va y vuelve del servidor con los
mismos enlaces, sin contenido duplicado.

### Fase 2: Sin restos y cancelable (fallos 2 y 3)

1. Escribir en `.sfb-partial-<uuid>` junto al destino y renombrar al terminar. En local, reutilizar
   `Staging` de `copy.rs` (`pub(super)`). En el servidor, un equivalente asíncrono: `Drop` no puede
   esperar, así que la limpieza es explícita en todas las salidas.
2. Renombrar no debe reemplazar nada. SFTP v3 falla si el nombre existe: buscar otro nombre libre, como
   hace `Staging::place`, con un máximo de intentos.
3. Mover `transfers.begin(transfer_id)` antes del desvío a SFTP y pasar el `CancelFlag` a
   `sftp::transfer`, dentro de `ProgressState`.
4. Comprobarlo en cada bloque de `copy_stream`, antes de cada elemento y en `remote_tree_size`. Una red
   parada no debe bloquear el botón: `tokio::select!` entre la lectura o escritura y una comprobación
   periódica (`CANCEL_POLL`, 200 ms).
5. Al cancelar: borrar el temporal y devolver `TRANSFER_CANCELLED`. Si se corta la conexión, el temporal
   queda en el servidor; el error debe decir su nombre.
6. Mover: cancelar deja de tener efecto cuando la copia ya tiene su nombre definitivo.
7. Frontend: quitar `isCancellable`. El botón aparece en todas las copias y movimientos.

**Criterio:** cancelar a mitad de un archivo grande, en los dos sentidos, para en menos de un segundo con
la conexión activa, no deja restos y conserva el origen.

### Fase 3: Errores de `sfb` (fallo 5)

1. `emit_err` traduce los marcadores conocidos y añade el código aparte, para que un script no dependa del
   texto: `{"ok": false, "error": "a folder can't be placed inside itself", "code": "COPY_INTO_SELF"}`.
2. Una sola tabla marcador → texto. Revisar `ACCESS_DENIED` con el mismo criterio.
3. Documentar `code` y sus valores (`errorCodes`) en `sfb schema`.

Quien compare hoy `error` con `COPY_INTO_SELF` deberá usar `code`: decirlo en el changelog.

### Fase 4: Cerrar el plan anterior

Actualizar el estado de `SAFE_COPY_PLAN.md` (publicado en la 0.28.0 y probado en la app y por SFTP) y
moverlo a `plans/done/`.

## Tests

Automáticos (Rust): `safe_child_name`; traducción de marcadores de `sfb`; el aviso de enlaces que salen de
la carpeta; el `CancelFlag` detiene `copy_stream` con lector y escritor en memoria, también si la lectura
no responde.

Contra un servidor real, en una carpeta de prueba y nunca sobre datos reales:

- Subir, descargar y copiar dentro del servidor una carpeta con enlace, enlace roto y ciclo.
- Cancelar un archivo grande y una carpeta con miles de archivos pequeños, en los dos sentidos.
- Cortar la red a mitad: error claro y origen intacto.
- Carpeta de destino sin permiso de escritura.
- Mover en los dos sentidos: el origen desaparece solo al final.

## Verificación (la ejecuta el desarrollador)

```sh
cargo test -q --manifest-path src-tauri/Cargo.toml
npm run lint 2>&1 | tail -40
npm run format:check
npm run build 2>&1 | tail -40
```

## Al terminar

Actualizar `PROJECT_CONTEXT.md` (`sftp.rs`, cancelación) y mover este plan a `plans/done/`.

# Path Autocomplete Remote Plan (autocompletado de rutas remotas)

Plan creado el 5 de diciembre de 2026. **No arrancar todavía**: este documento es solo el diseño.

## Contexto

El campo de ruta (breadcrumbs → modo edición, `features/navigation/components/PathInput`) ya
autocompleta carpetas e incluye historial de carpetas recientes, pero **solo para rutas locales**:

- `hooks/usePathSuggestions` descarta cualquier ruta `scheme://` (`SCHEME_PATH_RE` en
  `features/navigation/constants.ts`): `sftp://`, `smb://`, `tags://`, `recents://`.
- El historial (`hooks/useRecentPaths`) es global, solo de la sesión activa, y tampoco guarda
  rutas `scheme://`.

## Objetivo

Autocompletar también rutas SFTP (`sftp://<connId>/ruta`) sin que cada tecla sea una llamada de red.

## Problemas a resolver

1. **Coste por tecla**: `fs.readDirectory` en SFTP es un round trip. Con el debounce local
   (150 ms) se disparan muchas lecturas al escribir.
2. **Conexión caída / auth**: un error de auth no debe abrir diálogos ni toasts desde el
   autocompletado (fallo silencioso → sin sugerencias).
3. **Montajes SMB**: los shares SMB se navegan como rutas locales bajo `/Volumes/...`, así que hoy
   **sí** se autocompletan aunque sean de red. Decidir si se excluyen (detectar volumen de red).

## Propuesta

- `splitTypedPath` acepta `sftp://<connId>/...` y conserva el prefijo `sftp://<connId>` en `parent`.
- Debounce mayor para remoto (constante `REMOTE_SUGGESTION_DEBOUNCE_MS`, p. ej. 400 ms).
- Caché por carpeta padre (LRU pequeña, p. ej. 20 entradas, TTL corto) en vez de solo la última,
  para que borrar y reescribir no relea.
- Cancelar resultados obsoletos (ya existe el flag `cancelled`); valorar abortar en backend si
  `read_directory` remoto admite cancelación.
- Errores remotos: capturar y devolver `[]`, sin pasar por el manejo de errores de carga.
- Historial: guardar también rutas `sftp://` (navegar a ellas ya funciona vía `setPath`).

## Fuera de alcance

- Persistir el historial entre sesiones (decidido: solo sesión activa).
- Historial por tab (decidido: global; atrás/adelante ya cubre el historial por tab).

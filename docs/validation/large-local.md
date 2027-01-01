# Álbum local de 1150 archivos

Una selección de 1000 fotos y 150 vídeos cabe en un proyecto. El máximo local es de 1150 archivos cuando hay al menos una foto y de 150 cuando solo hay vídeos. Una pista WAV o MP3 puede acompañar a la selección. La copia desde el navegador exige archivos de más de cero bytes y menos de 8 GiB cada uno.

En **Nuevo proyecto**, arrastra el lote o usa **Seleccionar archivos**. La importación conserva una entrada por archivo y el orden recibido del navegador, aunque coincidan los nombres o los bytes. **Cancelar copia** interrumpe la transferencia en curso. Si los originales ya están en una carpeta de la biblioteca, puedes elegirla directamente y activar **Incluir fotos**. Studio lee esa carpeta por orden de nombre. Para indicar una secuencia numérica de cuatro cifras, usa nombres como `0001.jpg` y `1000.jpg`. La orden `create` del agente acepta el mismo identificador de carpeta y `photos: true`.

Al preparar la película, Studio agrupa las copias idénticas en una sola toma del catálogo, en la posición de la primera copia válida. El espacio y el tiempo de preparación dependen de los originales distintos, su resolución y su duración. La copia desde el navegador necesita además espacio para **todos** los archivos seleccionados. El objetivo de la película sigue admitiendo entre 1,5 y 600 segundos y requiere suficiente material válido y música. Un álbum grande puede producir una película breve.

En **Manual · sin conexión**, el análisis y el montaje se ejecutan en el equipo. En **Automático · Gemini**, el análisis visual de clips distintos, el audio y la dirección pueden generar cargos. Se requiere consentimiento en el proyecto y, desde el agente, permiso explícito para operaciones externas. Si los duplicados dejan demasiado poco material para la duración elegida, el trabajador ofrece la duración disponible antes de iniciar el análisis externo. Google Fotos mantiene su límite de 230 elementos con fotos o 30 vídeos solos. La invitación familiar admite hasta ocho archivos.

## Prueba reproducible

Ejecuta la prueba desde la raíz del proyecto en macOS o Linux con las dependencias instaladas.

```sh
(ulimit -n 128 && pnpm exec vitest run tests/album-import.test.ts --maxWorkers=1)
```

La prueba pasa cuerpos multipart por el receptor real y comprueba todas las posiciones y bytes, incluidos nombres repetidos y copias con el mismo contenido. Recorre un lote de 230 archivos, los dos máximos locales con pista, el rechazo de un archivo adicional y la limpieza después de cancelar una transferencia. También abre la carpeta desde la orden local del agente, comprueba los permisos del modo automático y vuelve a leer una carpeta con nombres de tres cifras. Las comprobaciones de preparación usan medios y proveedores simulados para contar las decodificaciones y las solicitudes. Esta prueba mide la admisión de archivos. El tiempo de renderizado depende de la máquina y del material.

# Google Fotos y Gemini en tu Mac

Son conexiones independientes. **Google Fotos** copia los archivos que seleccionas. **Gemini** analiza muestras de tus archivos y propone un montaje solo con tu autorización. Para editar sin enviar muestras usa **Manual**. El asistente se abre en **Mis proyectos → Conexiones**.

## 1. Actualiza Heirloom

Sal del estudio en la barra de menús o detén `pnpm dev` con Ctrl+C. Si utilizas el DMG, sustituye la aplicación por la nueva versión y ábrela. El instalador es de prueba para Apple Silicon y macOS 13 o posterior. Necesita Node 24 y FFmpeg. Tiene firma local y carece de notarización de Apple. Si macOS lo bloquea, usa la instalación desde el repositorio sin desactivar las protecciones del sistema.

Si lo ejecutas desde el clon habitual y ya tienes las herramientas, abre Terminal y ejecuta este bloque. Ajusta la primera línea si tu carpeta es otra.

```sh
cd "$HOME/Developer/heirloom-studio" &&
git switch main &&
git pull --ff-only origin main &&
pnpm install --frozen-lockfile &&
pnpm dev
```

Deja la Terminal abierta y visita [Heirloom en este Mac](http://127.0.0.1:3000/) en Brave o tu navegador habitual. El lanzador del Mac abre Brave si está instalado. Usa una sola instancia. No expongas el servidor a la red.

## 2. Configura Google Fotos

1. En [Google Cloud](https://console.cloud.google.com/), selecciona o crea un proyecto. En ese proyecto habilita [**Google Photos Picker API**](https://console.cloud.google.com/apis/library/photospicker.googleapis.com) (`photospicker.googleapis.com`). Comprueba el nombre completo para distinguirla de Google Picker API y Photos Library API.
2. En [Google Auth Platform](https://console.cloud.google.com/auth/overview) configura el nombre de la aplicación, correo de asistencia y contacto. Para una cuenta personal elige público externo. Si el estado es **En pruebas**, añade el correo de la cuenta que tiene las fotos en [Público → Usuarios de prueba](https://console.cloud.google.com/auth/audience).
3. En [Acceso a los datos](https://console.cloud.google.com/auth/scopes), declara el único permiso que solicita Studio. Permite leer los elementos seleccionados en Picker.

   ```text
   https://www.googleapis.com/auth/photospicker.mediaitems.readonly
   ```

4. En [Clientes](https://console.cloud.google.com/auth/clients) elige **Crear cliente → Aplicación de escritorio**. Descarga su JSON al crearlo. No hace falta registrar un puerto fijo para este tipo de cliente. Usa el JSON del cliente OAuth, nunca el de una cuenta de servicio.
5. En **Conexiones → Google Fotos → Elegir JSON de Google**, selecciona ese archivo en la ventana del Mac. **En el Llavero** indica que se guardó la configuración. Conserva el original en un lugar protegido o retíralo de Descargas cuando ya no lo necesites. No lo pongas en el proyecto ni en las carpetas de importación.
6. Ve a **Nuevo proyecto → Importar desde Google Fotos → Abrir Google Fotos**. Autoriza tu cuenta en la pestaña de Google, elige una foto y un vídeo de prueba y pulsa **Listo**. Vuelve a Studio, en el mismo navegador y perfil. Cuando veas **Google Fotos · 2 archivos**, comprueba la carpeta seleccionada y la duración sugerida. En **Manual** puedes crear el montaje sin usar Gemini.

### Si ya tenías un cliente web

En el cliente OAuth de tipo **Aplicación web**, registra en **URIs de redirección autorizados** las direcciones que uses, sin barra final.

- `http://127.0.0.1:3000/api/google-photos` para el lanzador.
- `http://localhost:3000/api/google-photos` si entras por localhost.

Con otro puerto copia la dirección que muestra **Conexiones → Retorno para clientes web**. Descarga el JSON actualizado y elígelo en el asistente. Si no dispones del secreto original, crea un cliente nuevo. Los clientes de escritorio reciben el retorno por un puerto temporal de `127.0.0.1`, que se cierra al volver, cancelar o caducar.

## 3. Configura y comprueba Gemini

1. Abre [Google AI Studio → API keys](https://aistudio.google.com/apikey). Crea una clave para Gemini API y revisa el proyecto, la [cuota](https://aistudio.google.com/rate-limit) y los [precios](https://ai.google.dev/gemini-api/docs/pricing). Las nuevas claves de autorización vienen restringidas a Generative Language API. Si reutilizas una clave estándar, limita su API a ese servicio. El servidor local realiza las llamadas, por lo que una restricción por sitio web puede impedirlas.
2. En **Conexiones → Gemini → Guardar clave en el Llavero**, pega la clave únicamente en el diálogo oculto de macOS. Nunca la escribas como comando, en GitHub ni en el chat. Si macOS pide acceso al Llavero, comprueba que acabas de iniciar la operación desde Heirloom y que reconoces tu instalación de Node.
3. Pulsa **Probar Gemini** si aceptas consumir cuota. Se realizan hasta tres solicitudes, sin reintentos automáticos, con un cuadro rojo, un segundo de silencio y un guion de tres cortes. No se lee tu biblioteca. **Probado** significa que se recibieron y validaron las tres respuestas en esa prueba. Guardar una clave por sí solo no demuestra que funcione.
4. Para probar la edición automática abre **Nuevo proyecto**, selecciona material ficticio, elige **Automático · Gemini** y revisa los permisos. En **Vista previa → Detalles del procesamiento** verás las etapas, modelos y tokens. La prueba de conexión no cuenta como permiso para procesar ningún proyecto.

**Protege los recuerdos familiares.** Según las [condiciones de Gemini](https://ai.google.dev/gemini-api/terms), en los servicios gratuitos Google puede usar entradas y resultados para mejorar sus productos y puede haber revisión humana. Hay diferencias regionales. Para contenido personal y de Google Fotos usa un proyecto cuyas condiciones excluyan ese uso, como un proyecto de pago con facturación activa y sin compartir datos para mejora. Verifica tú las condiciones de esa cuenta. Heirloom no puede conocer tu plan a partir de la clave. Con un lote de Google Fotos también te pide que confirmes el uso sin entrenamiento. Si tienes dudas, mantén **Manual**.

### Qué viaja y qué se guarda

- **Fotos** solicita una selección concreta. No sincroniza la fototeca, modifica los originales ni publica el montaje. Se guarda una copia local, en orden de captura. El token de acceso se usa en memoria. Al terminar o cancelar se intenta eliminar la sesión de Picker. No se conserva un token de renovación. La sesión local dura como máximo 30 minutos.
- **Gemini** recibe fotogramas, el audio de los clips que tienen sonido, transcripciones y datos del montaje para el proyecto autorizado. La pista musical se procesa en local. El catálogo, los resultados intermedios y las transcripciones quedan en la carpeta de trabajo.
- **Llavero** conserva las credenciales del asistente entre versiones, bajo `dev.computin.heirloomstudio.google`. El JSON y la clave se introducen fuera del navegador. En **Conexiones** puedes cambiarlos o quitarlos sin reiniciar. Termina los trabajos en curso antes de cambiarlos. Para revocar el acceso usa también [Conexiones de tu cuenta de Google](https://myaccount.google.com/connections) y elimina la clave que ya no uses en AI Studio.
- **Copias locales**. Activa FileVault y utiliza un disco cifrado para tus bibliotecas. Retirar el permiso no borra los archivos ya importados. En **Heirloom → Mostrar biblioteca** puedes retirar el lote cuando ningún proyecto dependa de él. Para borrar también un estudio de prueba aislado, detén sus dos procesos y retira sus directorios exclusivos de importación y trabajo. Evita eliminar artefactos individuales de una biblioteca activa.

El uso de datos recibidos de Google Fotos se ajustará a la [política de datos de usuario de Google](https://developers.google.com/terms/api-services-user-data-policy), incluidos los requisitos de uso limitado y las [políticas de Fotos](https://developers.google.com/photos/support/api-policy). Este piloto usa credenciales propias por instalación. La distribución a otras familias requiere completar las verificaciones aplicables y publicar las políticas correspondientes.

## Recuperar un montaje de Gemini

Si la primera versión falla después de analizar todos los clips, abre el proyecto en **Clips** o **Resumen**. Conserva la carpeta importada y la biblioteca de trabajo. **Reimportar** sustituye la selección y **Actualizar catálogo** puede volver a enviar muestras.

- **Montar en local** crea una edición en tres actos con los análisis guardados, el estilo y la duración elegidos. Respeta las opciones de voz y música del proyecto y exporta con el motor configurado. Funciona sin clave y sin nuevas solicitudes a Gemini. En **Clips** pulsa **Ver película** al terminar.
- **Reintentar con Gemini** pide una nueva selección de cortes con el catálogo guardado y los pulsos. Puede consumir cuota. Si quieres comparar después de montar en local, usa **Resumen → Proponer otro montaje**. La propuesta se revisa antes de sustituir la edición.

Estas opciones aparecen cuando el catálogo está completo, hay metraje y música suficientes y todavía no existe una edición. Si ves **Reintentar pendientes**, revisa primero los clips con errores. Si la duración supera el material disponible, usa la opción de ajuste que muestra el proyecto.

Que los tres controles de **Probar Gemini** hayan pasado confirma que los modelos respondieron al ejemplo. Un proyecto puede fallar si el modelo propone intervalos solapados, una pista de voz inexistente o cortes que no cubren la duración. El editor valida los tiempos antes de exportar y distingue estos casos de una respuesta truncada o un problema de acceso.

## Si algo falla

| Señal | Qué revisar |
| --- | --- |
| No aparece Conexiones | Comprueba que sustituiste el lanzador o actualizaste el clon y que no sigue activo un servidor anterior en el puerto 3000. |
| En el entorno | Las variables ya definidas tienen preferencia. Si quieres usar el Llavero deja vacías las de esa conexión y reinicia ambos procesos. |
| Llavero no disponible | Desbloquea tu sesión y el llavero de inicio. Verifica que usas Node 24 y la aplicación actualizada. |
| Google deniega el acceso | Comprueba el correo de prueba, la API habilitada, el proyecto del cliente OAuth, el permiso de Picker y la política de tu organización. |
| `redirect_uri_mismatch` | En un cliente web debe coincidir exactamente el protocolo, host, puerto y ruta. Actualiza el JSON después de cambiar la configuración. |
| El selector no termina | Conserva abierta la pestaña de Studio. Usa el mismo perfil y permite las cookies locales. Cancela la operación y vuelve a empezar si caducó. |
| Gemini rechaza la clave o el modelo | Una clave nueva puede tardar un minuto en activarse. Comprueba las restricciones, región y modelos en **Modelos y privacidad**. |
| Gemini devuelve 429 | Comprueba la cuota del modelo y los límites de frecuencia antes de volver a probar. |

El selector admite hasta 30 vídeos solos o 230 elementos con fotos, cada uno de menos de 8 GB. Google entrega [vídeos recodificados](https://developers.google.com/photos/picker/guides/media-items) de alta calidad. Para evaluar HDR original importa los archivos de cámara directamente. Para fotos JPEG, PNG o WebP se solicita la descarga sin datos de ubicación. Para otros formatos se pide una versión de hasta 8192 × 8192 y se comprueba su tipo. Un archivo incompatible o todavía en proceso cancela el lote completo sin afectar a los anteriores.

## Configuración avanzada

Las variables se leen en el servidor y en el worker. Usa el `.env` de tu clon o el de la biblioteca que utiliza el DMG. Si existe `~/Developer/heirloom-studio/package.json`, el DMG usa esa carpeta de datos. En caso contrario usa `~/Library/Application Support/Heirloom Studio/Biblioteca`. Mantén ese archivo privado, fuera de Git y con permisos de solo usuario. Evita duplicar claves del Llavero en texto plano.

| Variable | Uso |
| --- | --- |
| `GOOGLE_PHOTOS_CLIENT_TYPE` | `installed` para escritorio o `web` para el cliente anterior. Por defecto es `web`. |
| `GOOGLE_PHOTOS_CLIENT_ID`, `GOOGLE_PHOTOS_CLIENT_SECRET` | Valores del mismo cliente de Google Cloud. En escritorio usa el secreto si lo incluye el JSON. |
| `GOOGLE_GENERATIVE_AI_API_KEY` | Clave de AI Studio. También se acepta `GEMINI_API_KEY` si la primera está vacía. |
| `VISION_MODEL`, `TRANSCRIPTION_MODEL`, `DIRECTOR_MODEL` | Por defecto, `gemini-3.5-flash-lite` para visión y audio y `gemini-3.8-flash` para montaje. Si no especificas audio, hereda el modelo de visión. |

Desde el 1 de diciembre de 2026 [Google redirige dos modelos retirados](https://ai.google.dev/gemini-api/docs/deprecations). Al reiniciar, tanto el servidor como el proceso de edición usan directamente sus sustitutos. Heirloom conserva tu archivo `.env`.

| Identificador antiguo | Modelo efectivo |
| --- | --- |
| `gemini-2.5-flash` | `gemini-3.5-flash-lite` |
| `gemini-2.5-pro` | `gemini-3.8-flash` |

Los demás valores personalizados se respetan, incluido `gemini-2.5-flash-lite`. Revisa los valores actuales en **Conexiones → Modelos y privacidad**. El historial conserva los nombres registrados en solicitudes anteriores. Si configuras `PRICES_PER_MILLION`, usa los identificadores efectivos y los precios de tu cuenta.

Para una prueba opcional de edición completa con una clave real, desde el repositorio ejecuta `HS_ALLOW_LIVE_GEMINI=true pnpm test:gemini`. Genera diez vídeos sintéticos en una biblioteca temporal. Puede consumir bastante más cuota que el botón de prueba. Las pruebas habituales y el CI usan respuestas de Google simuladas y credenciales ficticias.

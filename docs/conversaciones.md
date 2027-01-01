# Interpretar conversaciones en Heirloom Studio

En **Nuevo proyecto**, deja **Cuidar las voces** activo. Selecciona **Interpretar conversaciones** para usar también las palabras. El texto queda guardado en el proyecto. Revisa el audio, las imágenes y las transcripciones antes de compartir. Los títulos del panel describen posibles funciones del diálogo y pueden ser incorrectos.

## Opción local en español o inglés

En un Mac con Homebrew, desde el directorio del repositorio, ejecuta el instalador una vez.

```bash
bash scripts/activar-conversaciones.command
```

El instalador usa `brew install whisper.cpp` si falta el ejecutable y descarga el modelo multilingüe base a `~/.heirloom/ggml-base.bin` (148 MB). Comprueba su SHA-256 y conserva los archivos anteriores. [whisper.cpp](https://github.com/ggml-org/whisper.cpp) y [Whisper](https://github.com/openai/whisper) se distribuyen bajo licencia MIT.

Cierra la app y vuelve a abrirla. Desde la terminal reinicia tanto la web como el trabajador. Para usar una instalación existente puedes indicar las rutas absolutas al ejecutable y al modelo multilingüe en `WHISPER_PATH` y `WHISPER_MODEL`. Sin esas variables el programa busca `whisper-cli` en el PATH y el modelo en la ubicación anterior.

El modo manual funciona sin conexión tras la instalación. Silero localiza posibles voces. En las grabaciones cortas con poca voz detectada hace una segunda escucha que reduce el ruido grave y agudo. Esa señal se usa solo para buscar momentos. El montaje y Whisper usan la grabación sin ese filtro. Elige el idioma hablado antes de crear el proyecto. Studio cruza los tiempos de ambas fuentes, agrupa las respuestas cercanas y aplica reglas de lenguaje en español. Una frase negada, un acento, el ruido o la ironía pueden cambiar la interpretación. Si falla la transcripción, se muestra un aviso y se conservan las reglas de voz y pausas. Ningún fallo local activa Gemini.

Si Whisper devuelve palabras con poco respaldo, Studio conserva el audio para escuchar y omite la frase en las citas y subtítulos. En **Clips** sigue **Por escuchar** para revisar las grabaciones sin texto. Un fragmento puede contener ruido, voces lejanas o un error de detección. Los puntos suspensivos al comienzo, en medio o al final de una cita señalan texto omitido. Si falta una parte del intercambio, Studio evita atribuirle una emoción o sugerir música por esas palabras. Las peticiones de privacidad siguen teniendo prioridad. Las frases separadas por una omisión no forman una cita exacta. Revisa las palabras antes de compartir una película. Si tu versión de `whisper-cli` no entrega la información de confianza con `-ojf`, actualiza `whisper.cpp` para obtener texto.

## Opción con Gemini

El modo automático requiere una clave de Gemini y autorización explícita para enviar las muestras. Si activas la interpretación, la misma solicitud de audio pide también la intención de cada intervención en su contexto. El director recibe el resultado y el mezclador comprueba qué frases completas se oyen en el corte real. La simulación queda fuera de este análisis.

## Cómo se monta la película

| Lectura editorial | Qué se intenta conservar | Música sugerida |
| --- | --- | --- |
| Recuerdo | Pregunta, respuesta y hasta un segundo de reacción | Nostalgia alrededor de la toma. Solo grabación durante el relato |
| Afecto | Palabras y reacción | Ternura fuera del intercambio |
| Celebración | Logro o felicitación con la voz en primer plano | Alegría a volumen reducido durante la voz |
| Coordinación | La imagen puede ceder tiempo a una frase más significativa | Si cede tiempo, se apaga la voz |
| Momento delicado | Revisión manual del fragmento | Sonido original apagado en el montaje inicial |
| Sin indicios claros | Duración y pausas de la voz | Se conserva el criterio de mezcla anterior |

**Elegir la música según el diálogo** permite que Walzer adapte la pista del primer montaje al intercambio completo de mayor prioridad que quedó audible. Puedes desactivar esa opción y elegir la pista tú mismo. Una pista importada siempre conserva su identidad. En **Montaje**, pulsa una etiqueta para ir a la toma y escucha el resultado. En la pista debajo de la imagen puedes activar o retirar música. En **Ajuste fino** controlas la grabación. Después de la primera propuesta se respetan las elecciones manuales.

La clasificación no es un filtro de privacidad. Un fragmento delicado puede pasar inadvertido. El texto permanece en el catálogo y las imágenes se pueden seguir viendo aunque se apague su audio.

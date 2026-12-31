# Cómo evaluamos la película familiar

La referencia inicial es la versión de main del PR 3, con el mismo álbum, duración, pista y orientación para cada comparación. Cada pase registra versión, equipo, motor efectivo, uso de caché y tiempos. Los originales permanecen en el equipo del usuario.

## Criterio editorial

Reproduce las dos películas completas en orden aleatorio y con sonido. Puntúa cada dimensión de 1 a 5 y anota el segundo de cada problema. Un 1 indica un defecto que obliga a editar, un 3 un resultado correcto pero genérico y un 5 una decisión que conservarías al compartir. La meta es 4 o más en **cada** dimensión. Si falta evidencia, registra pendiente.

| Dimensión | Qué comprobar |
|---|---|
| Apertura | En los primeros tres segundos se entiende el lugar o la relación que importa. |
| Ritmo | Los cambios siguen el pulso cuando hay margen, se entienden las frases y los gestos tienen tiempo de terminar. |
| Variedad | Cambian los tamaños de plano, los sujetos y la energía. Ningún plano redundante desplaza un recuerdo distinto. |
| Emoción | Hay un momento familiar reconocible y se oyen sus voces cuando corresponda. El movimiento por sí solo no prueba emoción. |
| Cierre | La última toma resuelve la historia. Se alcanza a leer el crédito y el audio no se corta en mitad de una frase. |

Pregunta a quien conoce el álbum si compartiría la película y cuenta las correcciones hasta que responda que sí. La meta es tres o menos. Una prueba sintética, un análisis automático o una demo de paisajes no pueden aprobar esta parte.

## Pruebas repetibles

- Ejecuta `pnpm qa:zapallar --synthetic` con Bloodshot 0.1.1 y FFmpeg. Repite con `--synthetic --album` para añadir 142 JPEG a los 12 vídeos. El catálogo mixto debe incluir ambas clases de fuente y usar ambas en la película. La meta de 120 segundos corresponde a la primera pasada en el Mac con los 12 MOV, sin fotos ni caché previa.
- Con los originales, omite `--synthetic`. Para el ensayo mixto usa una carpeta local que contenga las copias de 12 vídeos y 142 fotos compatibles y especifica su nombre en `ZAPALLAR_ALBUM`. La pista se encuentra en la raíz de imports. Usa `HEIRLOOM_VIDEOTOOLBOX=true` para probar la aceleración. Cada ejecución guarda resultados.json, sin enviar medios ni invocar Gemini.
- Comprueba 11 HDR, 7 verticales, 900 fotogramas, H.264 y AAC, sincronización dentro de un fotograma, sonoridad de −14 ±1 LUFS, pico máximo de −1 dBTP, hashes originales y repetición idéntica por motor. Registra por separado el primer render con preparación y el segundo motor con el catálogo preparado.
- En Montaje prueba tres alternativas, pide una apertura y un cierre, comprueba que se explicitan las coincidencias ausentes, mueve una toma, deshaz y rehace. Verifica los tramos en la prueba local y en el MP4 exportado. La vista rápida aproxima el acabado y puede hacer una pausa al cambiar de archivo.
- En macOS comprueba arranque, importación desde Fotos, cierre, reinicio y persistencia. Distingue la compilación en CI de las comprobaciones de escritorio.
- Para cada PR exige CI verde y última revisión de Codex sin P0 ni P1. Una revisión sin comentarios cuenta como limpia. Si la tercera revisión aún encuentra P0 o P1, detén el merge.

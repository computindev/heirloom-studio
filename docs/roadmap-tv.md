# Heirloom TV · Noche en casa

**Propuesta para validar con familias.** La prueba de producto es que alguien que jamás abrió Studio pueda encontrar su momento favorito y volver a verlo con el mando. El primer caso será «La cosecha». Los títulos de escenas aquí son ilustrativos.

**Prueba local en el navegador.** Con un MP4 verificado, abre **Vista previa → Ver en TV**. Si el servicio está apagado, pulsa **Activar Heirloom TV**. Mantén Studio abierto y el equipo despierto. **Gestionar pantallas** abre la exportación elegida en esta biblioteca. Solo se comparte cuando eliges la pantalla y confirmas la publicación. Consulta la [guía de instalación y permisos](architecture/television.md) para usar HDMI o una TV de tu red.

## Un domingo en el salón

1. En el Mac, quien edita revisa «La cosecha», elige una portada y pulsa **Mostrar en la sala**. Ve la tele de destino, la versión y cuánto tiempo estará disponible. Solo se publica ese montaje aprobado.
2. Al abrir Heirloom TV, una imagen quieta ocupa la pantalla. Aparecen el título, la duración y un único botón seleccionado, **Ver juntos**. Si hay una película a medias, aparece **Continuar** con la alternativa **Desde el principio**. Nada empieza con sonido por su cuenta.
3. Alguien dice «¡vuelve a la cosecha!». Una pulsación hacia abajo abre **Volver a un momento**. Con izquierda, derecha y OK se llega a una escena sin buscar el segundo exacto. Cada miniatura procede del montaje aprobado. Los títulos se pueden cambiar en Studio.
4. Después del último plano hay silencio. Se ofrecen **Volver a ver**, **Otra película** y **Terminar**. Una selección opcional de diez minutos, **Noche en familia**, combina cortos aprobados. Se ve la duración antes de empezar y al terminar se detiene.
5. Si la abuela quiere contar cómo fue ese día, **Añadir mi recuerdo** muestra un código que abre la grabación en el móvil. Ella la escucha, decide si enviarla y el editor acepta o descarta la propuesta. Se conserva el montaje anterior. Esta función viene después de validar la reproducción.

## Qué construir y en qué orden

| Etapa                   | Producto                                                                                                                                                                                                  | Prueba que permite avanzar                                                                                                                                     |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 · Prueba de salón     | Con un navegador y un mando simulado, probar portada, capítulos, pausa y reanudación. Usar una demo pública y luego un MP4 de la cosecha en privado.                                                      | Al menos 4 de 5 personas de dos generaciones inician la película sin ayuda y encuentran una escena en 15 s.                                                    |
| 1 · Ver en la TV        | Desde el Mac, enviar el MP4 verificado a una pantalla compatible mediante AirPlay. Ofrecer HDMI como alternativa. Probar qué ocurre al cerrar la tapa o perder la conexión.                               | Imagen y audio sincronizados durante la película, sin recortes de títulos o caras, y recuperación clara al interrumpir la sesión.                              |
| 2 · Aplicación de salón | Empezar por tvOS si las familias piloto tienen Apple TV. Si predomina Google TV, invertir el orden. Mando, capítulos, catálogo autorizado, subtítulos si existen y progreso por pantalla.                 | Emparejar en menos de 60 s sin teclear contraseñas en la TV. Reproducir en dos acciones desde el inicio, reanudar a ±1 s y superar las pruebas de privacidad.  |
| 3 · Otras casas         | Biblioteca opcional con copia cifrada de películas aprobadas, autorización por dispositivo e invitaciones revocables. Priorizar Google TV, Fire TV, Samsung o LG según los televisores reales del piloto. | Los abuelos pueden ver una película con el Mac apagado. Una invitación caducada no abre nada. El editor puede retirar cualquier permiso y comprobar su efecto. |
| 4 · Tradiciones         | Una recomendación discreta como «Hace un año» o «Para esta noche» y relatos de voz opcionales. Los eventos se basan en fechas confirmadas por quien edita.                                                | En un piloto de dos semanas, al menos 3 de 5 familias vuelven a ver una película por iniciativa propia. Preguntar qué repetirían o esconderían.                |
| 5 · El legado familiar  | Relatos, mensajes para el futuro y documentales con aportaciones de varias generaciones.                                                                                                                  | Tres generaciones crean una historia, controlan permisos y restauran una copia fuera de Studio.                                                                |

## Confianza en una pantalla compartida

- Vincular mediante un código de un solo uso de cinco minutos o QR. Confirmar en Studio el nombre de la TV y las películas. Una pantalla recién vinculada empieza vacía. Permitir una sesión de invitados que se borra al salir.
- Mantener las sugerencias dentro del catálogo autorizado. Permitir ocultar personas o fechas mediante exclusiones editoriales. Nada de reconocimiento facial obligatorio, avances en la pantalla del sistema ni reproducción automática.
- Al retirar una película, invalidar la reproducción y borrar portada, capítulos y progreso en la TV conectada en menos de 30 s. Para una pantalla sin red, mostrar un estado neutro y exigir revalidación. La primera versión evita descargas permanentes. Una copia ya exportada fuera de la app no se puede retirar.
- Probar desde tres metros, con luz de día y de noche. Mantener un margen seguro del 5 %, textos principales de al menos 32 px en 1080p, contraste mínimo 4,5:1, foco visible, movimiento reducido y una ruta clara de vuelta. Sin gestos obligatorios.

## Decisiones técnicas

En la primera etapa, AirPlay depende de un emisor activo. La aplicación local también necesita una fuente encendida. Para reproducir con independencia del Mac se evaluará en la tercera etapa un servicio privado opcional y su coste por hora de vídeo. Confirmar primero que las familias aceptan ese almacenamiento.

Reutilizar la verificación de salida de `src/server/effect/pipeline/run.ts` y el MP4 H.264/AAC SDR comprobado. Crear una copia de publicación inmutable por revisión con identificador de contenido, duración, títulos, portada y comienzos de capítulo derivados de los fotogramas de la edición. Si cambia el montaje, solicitar aprobación de la nueva versión y reiniciar sus puntos de reproducción.

Usar el soporte de rangos de `src/server/functions/media.server.ts` como referencia para un servicio de reproducción separado y autenticado. Mantener el editor en localhost. La TV nunca recibe rutas, fuentes, proxies, accesos de Google Fotos ni credenciales de IA. Medir tiempo hasta el primer fotograma, pausas inesperadas y deriva de audio. Meta inicial en red doméstica de referencia de 100 Mbps, menos de 3 s hasta el vídeo en 19 de 20 arranques y desviación audiovisual de hasta un fotograma. Documentar dispositivo y red.

## Guion de aceptación de La cosecha

Con una familia que dé permiso, usar el vídeo de 30 s y una versión larga para probar reanudación. Aprobar solo una película y dejar un borrador con una portada distinta. Pedir a otra persona que la encuentre, salte a un momento concreto, pause, cierre la app y vuelva. Desconectar la red, reconectar, retirar el permiso desde Studio y buscar rastros de ambas portadas. Registrar tiempos, errores y comentarios con consentimiento, sin guardar imágenes familiares. Una demo de paisajes solo valida la interacción.

## Fase 5 · El legado familiar

Un nieto encuentra una foto de un almuerzo en el huerto. Su abuela graba desde el móvil por qué plantaron aquel manzano. Pueden escuchar la grabación juntos, corregir la fecha y decidir quién la recibirá. Al volver a la tele la familia oye la historia con la voz de quien la vivió.

1. **Relatos sobre fotografías.** Desde un QR temporal, invitar a una persona concreta a grabar, escuchar, repetir o descartar su voz. Vincular el relato a la foto, su autor y la fecha aproximada. Conservar el original.
2. **Mensajes para el futuro.** Elegir destinatarios y fecha de entrega. Permitir cambiar, aplazar o cancelar el mensaje y prever quién lo administrará si el autor ya no puede hacerlo.
3. **Historias compartidas.** Recibir fotos, vídeos y voces de varias generaciones en una bandeja privada. Pedir permiso antes de añadir una aportación al montaje. Mostrar las dudas sobre fechas o nombres para que la familia las resuelva.
4. **Documentales familiares.** Proponer capítulos por época y acontecimiento, manteniendo la procedencia y el consentimiento de cada pieza. Guardar las revisiones y permitir exportar película, originales y metadatos abiertos. Nunca imitar la voz de un familiar.

**Criterio de aceptación.** Tres generaciones consiguen construir y reproducir una historia juntas. Una aportación rechazada y un mensaje futuro quedan fuera del televisor y de sus miniaturas. Retirar un permiso bloquea las versiones afectadas en los dispositivos conectados y permite preparar otra película sin ese material. Explicar el límite de las copias ya exportadas. Verificar que el archivo exportado se puede restaurar en otro equipo sin depender del servicio.

## Fase 1 · Prueba de reproducción en casa

Usar un álbum ficticio de cosecha en el huerto, con retratos, planos abiertos y una mezcla de fotos y vídeos. Desde **Vista previa → Ver en TV**, la app de macOS abre la exportación verificada con un selector AirPlay nativo. Al trabajar desde la terminal en el Mac se usa QuickTime y Duplicar pantalla. Por HDMI, mover la ventana y elegir pantalla completa. Una duplicación muestra el escritorio entero. Cerrar antes las ventanas privadas.

Comprobar que la revisión corresponde a la vista previa. Elegir la TV, iniciar la reproducción y revisar las caras junto al borde, el título y el crédito de cierre. Desconectar y reconectar AirPlay, reanudar desde el reproductor y probar también con HDMI. Con la tapa cerrada el Mac puede entrar en reposo. El emisor debe estar activo. Anotar modelo de TV, sistema, tiempo de inicio y sincronización. La compilación en macOS y las pruebas de navegador no acreditan la conexión física.

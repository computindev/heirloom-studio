# Heirloom TV · Noche en casa

**Propuesta para validar con familias.** La prueba de producto es que alguien que jamás abrió Studio pueda encontrar su momento favorito y volver a verlo con el mando. El primer caso será «Zapallar 2026». Los títulos de escenas aquí son ilustrativos.

## Un domingo en el salón

1. En el Mac, quien edita revisa «Zapallar 2026», elige una portada y pulsa **Mostrar en la sala**. Ve la tele de destino, la versión y cuánto tiempo estará disponible. Solo se publica ese montaje aprobado.
2. Al abrir Heirloom TV, una imagen quieta ocupa la pantalla. Aparecen el título, la duración y un único botón seleccionado, **Ver juntos**. Si hay una película a medias, aparece **Continuar** con la alternativa **Desde el principio**. Nada empieza con sonido por su cuenta.
3. Alguien dice «¡vuelve a la ola!». Una pulsación hacia abajo abre **Volver a un momento**. Con izquierda, derecha y OK se llega a una escena sin buscar el segundo exacto. Cada miniatura procede del montaje aprobado. Los títulos se pueden cambiar en Studio.
4. Después del último plano hay silencio. Se ofrecen **Volver a ver**, **Otra película** y **Terminar**. Una selección opcional de diez minutos, **Noche en familia**, combina cortos aprobados. Se ve la duración antes de empezar y al terminar se detiene.
5. Si la abuela quiere contar cómo fue ese día, **Añadir mi recuerdo** muestra un código que abre la grabación en el móvil. Ella la escucha, decide si enviarla y el editor acepta o descarta la propuesta. Se conserva el montaje anterior. Esta función viene después de validar la reproducción.

## Qué construir y en qué orden

| Etapa | Producto | Prueba que permite avanzar |
|---|---|---|
| 0 · Prueba de salón | Con un navegador y un mando simulado, probar portada, capítulos, pausa y reanudación. Usar una demo pública y luego un MP4 propio de Zapallar en privado. | Al menos 4 de 5 personas de dos generaciones inician la película sin ayuda y encuentran una escena en 15 s. |
| 1 · Ver en la TV | Desde el Mac, enviar el MP4 verificado a una pantalla compatible mediante AirPlay. Ofrecer HDMI como alternativa. Probar qué ocurre al cerrar la tapa o perder la conexión. | Imagen y audio sincronizados durante la película, sin recortes de títulos o caras, y recuperación clara al interrumpir la sesión. |
| 2 · Aplicación de salón | Empezar por tvOS si las familias piloto tienen Apple TV. Si predomina Google TV, invertir el orden. Mando, capítulos, catálogo autorizado, subtítulos si existen y progreso por pantalla. | Emparejar en menos de 60 s sin teclear contraseñas en la TV. Reproducir en dos acciones desde el inicio, reanudar a ±1 s y superar las pruebas de privacidad. |
| 3 · Otras casas | Biblioteca opcional con copia cifrada de películas aprobadas, autorización por dispositivo e invitaciones revocables. Priorizar Google TV, Fire TV, Samsung o LG según los televisores reales del piloto. | Los abuelos pueden ver una película con el Mac apagado. Una invitación caducada no abre nada. El editor puede retirar cualquier permiso y comprobar su efecto. |
| 4 · Tradiciones | Una recomendación discreta como «Hace un año» o «Para esta noche» y relatos de voz opcionales. Los eventos se basan en fechas confirmadas por quien edita. | En un piloto de dos semanas, al menos 3 de 5 familias vuelven a ver una película por iniciativa propia. Preguntar qué repetirían o esconderían. |

## Confianza en una pantalla compartida

- Vincular mediante un código de un solo uso de cinco minutos o QR. Confirmar en Studio el nombre de la TV y las películas. Una pantalla recién vinculada empieza vacía. Permitir una sesión de invitados que se borra al salir.
- Mantener las sugerencias dentro del catálogo autorizado. Permitir ocultar personas o fechas mediante exclusiones editoriales. Nada de reconocimiento facial obligatorio, avances en la pantalla del sistema ni reproducción automática.
- Al retirar una película, invalidar la reproducción y borrar portada, capítulos y progreso en la TV conectada en menos de 30 s. Para una pantalla sin red, mostrar un estado neutro y exigir revalidación. La primera versión evita descargas permanentes. Una copia ya exportada fuera de la app no se puede retirar.
- Probar desde tres metros, con luz de día y de noche. Mantener un margen seguro del 5 %, textos principales de al menos 32 px en 1080p, contraste mínimo 4,5:1, foco visible, movimiento reducido y una ruta clara de vuelta. Sin gestos obligatorios.

## Decisiones técnicas

En la primera etapa, AirPlay depende de un emisor activo. La aplicación local también necesita una fuente encendida. Para reproducir con independencia del Mac se evaluará en la tercera etapa un servicio privado opcional y su coste por hora de vídeo. Confirmar primero que las familias aceptan ese almacenamiento.

Reutilizar la verificación de salida de `src/server/effect/pipeline/run.ts` y el MP4 H.264/AAC SDR comprobado. Crear una copia de publicación inmutable por revisión con identificador de contenido, duración, títulos, portada y comienzos de capítulo derivados de los fotogramas de la edición. Si cambia el montaje, solicitar aprobación de la nueva versión y reiniciar sus puntos de reproducción.

Usar el soporte de rangos de `src/server/functions/media.server.ts` como referencia para un servicio de reproducción separado y autenticado. Mantener el editor en localhost. La TV nunca recibe rutas, fuentes, proxies, accesos de Google Fotos ni credenciales de IA. Medir tiempo hasta el primer fotograma, pausas inesperadas y deriva de audio. Meta inicial en red doméstica de referencia de 100 Mbps, menos de 3 s hasta el vídeo en 19 de 20 arranques y desviación audiovisual de hasta un fotograma. Documentar dispositivo y red.

## Guion de aceptación de Zapallar

Con una familia que dé permiso, usar el vídeo de 30 s y una versión larga para probar reanudación. Aprobar solo una película y dejar un borrador con una portada distinta. Pedir a otra persona que la encuentre, salte a un momento concreto, pause, cierre la app y vuelva. Desconectar la red, reconectar, retirar el permiso desde Studio y buscar rastros de ambas portadas. Registrar tiempos, errores y comentarios con consentimiento, sin guardar imágenes familiares. Una demo de paisajes solo valida la interacción.

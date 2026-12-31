# Importar desde Google Fotos

En **Nuevo proyecto → Importar desde Google Fotos**, pulsa **Abrir Google Fotos**. Elige la cuenta, concede el permiso y marca los archivos. Al pulsar **Listo** vuelve a Studio. La carpeta queda seleccionada cuando termina la copia. Elige una pista WAV o MP3 local. Si quieres mantener el montaje en este equipo, usa **Manual**.

## Configuración para el piloto local

1. En [Google Cloud](https://console.cloud.google.com/) configura un proyecto y habilita **Google Photos Picker API**. En Google Auth Platform configura la aplicación y añade las cuentas del piloto como usuarios de prueba si corresponde.
2. Crea un cliente OAuth de tipo **Aplicación web** para esta instalación local. Registra las dos URL de redirección exactas, `http://127.0.0.1:3000/api/google-photos` y `http://localhost:3000/api/google-photos`. El lanzador de macOS usa la primera. Si cambias de puerto, registra la variante correspondiente.
3. Añade `GOOGLE_PHOTOS_CLIENT_ID` y `GOOGLE_PHOTOS_CLIENT_SECRET` a tu archivo local `.env` sin sobrescribir las demás variables. Usa el directorio de datos de Studio si instalaste el DMG. Reinicia el estudio. La clave de Gemini es independiente. No guardes credenciales en el repositorio, en el paquete de la app o en mensajes.
4. Haz una prueba con una foto y un vídeo no privados. Verifica que ambos se reproducen en el catálogo, que el orden sigue la captura, que el original sigue en Google y que cancelar una segunda selección deja intacta la primera.

Antes de distribuir a familias, completar el proceso de verificación que corresponda en Google, publicar las políticas de privacidad y preparar una autorización gestionada para instalaciones de escritorio. El piloto utiliza credenciales web configuradas por el propietario de cada instalación. Nunca empaquetar un secreto web compartido.

## Alcance, calidad y privacidad

- El [permiso de lectura de Picker](https://developers.google.com/photos/overview/authorization) se limita a la selección activa. El conector no sincroniza la biblioteca, publica películas ni cambia álbumes en Google. El acceso general anterior se retiró el 31 de marzo de 2025.
- Los [vídeos descargados](https://developers.google.com/photos/picker/guides/media-items) son versiones de alta calidad recodificadas por Google. Para evaluar originales HDR o varias pistas de audio usa la importación local de los MOV. Se solicitan fotos JPEG, PNG y WebP con descarga sin ubicación. Para otros formatos se pide una versión de hasta 8192 × 8192 y se comprueba que el formato recibido sea compatible.
- Límite de 30 vídeos si solo hay vídeos, o 200 elementos con fotos. Cada archivo debe pesar menos de 8 GB. Se guarda una nueva carpeta por importación. Si hay un vídeo en proceso, un formato incompatible o una copia fallida, se descarta el lote y puedes repetirlo cuando esté listo. Cancelar no elimina lotes ya guardados.
- La selección vence en un máximo de 30 minutos, o antes si Google lo indica. El token permanece en memoria del servidor local. No se solicita renovación en segundo plano. Al terminar o cancelar se intenta eliminar la sesión de Picker. Puedes retirar el permiso en tu cuenta de Google. Esto no borra copias ya importadas. Para eliminarlas localmente, revisa primero si tus proyectos dependen de ellas.
- La importación no invoca a Gemini. El modo automático es otra decisión y exige autorización expresa para enviar muestras. Usa solo material que puedas compartir con el proveedor. No envíes datos de Google Fotos a proveedores que los usen para entrenar modelos generales.

Las pruebas de `tests/photos.test.ts` simulan respuestas de Google. La prueba de navegador en `tests/local.spec.ts` comprueba la vuelta y cancelación sin contactar con Google. La reproducción real requiere completar el piloto con una cuenta autorizada.

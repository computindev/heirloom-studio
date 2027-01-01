# Volver a montar un álbum local

En **Nuevo proyecto**, elige la carpeta y revisa **En la carpeta** y **Para este montaje**. El primer recuento muestra los archivos compatibles disponibles. El segundo muestra la selección que se enviará a preparación. Desmarcar **Incluir fotos** permite hacer un corte de los vídeos y ver cuántos quedan.

Al confirmar una importación local, Studio guarda en este navegador un identificador de carpeta y una huella de la selección. En **Manual · sin conexión**, las fotos de esa misma selección vuelven a estar incluidas al reabrirla. Para una carpeta anterior sin confirmación, una carpeta modificada u otro navegador, elige **Incluir fotos** o **Usar solo los vídeos**. Una carpeta con solo fotos requiere incluirlas para crear el montaje.

La preferencia automática se limita al modo manual. Cambiar la carpeta, la selección de fotos o el modo restablece el consentimiento externo. Un lote de Google Fotos conserva su confirmación de uso limitado con Gemini. Los aportes familiares mantienen su selección de originales y créditos aprobados.

## Pruebas reproducibles

Ejecuta estas pruebas desde la raíz del proyecto con las dependencias instaladas.

```sh
pnpm exec playwright test tests/reopen-album.spec.ts --workers=1
pnpm exec vitest run tests/album-import.test.ts tests/google.test.ts tests/family-contributions.test.ts tests/agent-tools.test.ts --maxWorkers=1
pnpm typecheck
```

En la base `3fda6cf`, la prueba de navegador confirmó que la casilla estaba marcada después de importar una foto y un vídeo y desmarcada al recargar y elegir la misma carpeta. Las pruebas usan archivos sintéticos y bibliotecas temporales. Comprueban el indicador de fotos, el modo y el consentimiento del proyecto guardado para el álbum completo de 1000 fotos y 150 vídeos y para un corte de solo vídeos. También comprueban el cambio de carpeta, una selección manual de solo fotos y la caducidad de la revisión cuando se reemplaza un archivo.

La consulta local lee los nombres y metadatos de archivos regulares compatibles en la carpeta elegida. Omite enlaces, archivos de música y subdirectorios. Devuelve recuentos y una huella opaca. El servidor vuelve a comprobar la huella al crear el proyecto. Una carpeta familiar, temporal, desconectada o excluida del selector carece de vista previa general.

El recuento se hace antes de decodificar. Un archivo dañado o una copia repetida pueden reducir el material utilizable durante la preparación. La huella identifica los archivos por nombre, dispositivo, inodo, tamaño y fechas de modificación y cambio. Si el navegador pierde el almacenamiento local, la siguiente apertura vuelve a pedir la elección. La comprobación cubre el momento de crear el proyecto. El trabajador conserva su lectura habitual de los originales al preparar el montaje.

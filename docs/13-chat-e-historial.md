# Chat de texto e historial compartido

## Conversaciones y búsqueda

`ChatPage.jsx` selecciona el chat y monta `ChannelChatWorkspace.jsx`. General
usa `useChat.js`, el historial SQLite y el transporte WebRTC. Los chats
adicionales del canal propio usan el catálogo y el historial local de
`text_chats.go`. Cada chat adicional guarda sus mensajes por código de canal e ID
de chat.

El encabezado muestra el nombre y el icono del chat seleccionado. **Buscar
mensajes** filtra el historial por texto, autor, nombre de archivo o enlace.
**Historial compartido** agrupa imágenes, archivos y enlaces en vistas separadas.
**Ir al mensaje** vuelve a la conversación y resalta el mensaje de origen.
**Copiar mensaje** copia el texto completo cuando está disponible.

`ChatHistory.jsx` muestra un único estado vacío, agrupa mensajes consecutivos
del mismo autor y conserva la posición de lectura. Si el usuario está al final,
el historial sigue los mensajes nuevos. La cabecera del grupo muestra el rol
cuando puede asociarlo al autor y la hora de envío. Los enlaces se resaltan y
se abren desde el chat.

## Adjuntos

1. `ChatInput.jsx` y `ChannelChatWorkspace.jsx` incorporan archivos mediante el
   clip, arrastre o pegado de capturas. El borrador permite retirar adjuntos antes
   de enviar.
2. `chat_attachment.go` valida los límites de entrada. Las imágenes admiten hasta
   **16 MiB** antes de optimizarse a WebP. Los demás archivos admiten **2 MiB**.
3. En General, los adjuntos viajan por el canal de datos y se guardan en SQLite.
   También pueden guardarse al probar General sin otro participante conectado.
   Los chats adicionales guardan los adjuntos localmente según sus permisos.
4. Una imagen se abre en un visor centrado al hacer clic. El visor tiene un
   marco fino y dos controles arriba a la derecha: descargar y cerrar. Los
   demás archivos se guardan desde el mensaje o desde el historial compartido.

## Edición y eliminación

El menú contextual de un mensaje propio permite editar texto o eliminar el
mensaje. La edición muestra «Editado» y la eliminación pide confirmación.

`chat_message_actions.go` valida la autoría registrada para General y aplica
la acción al historial local. En mensajes antiguos de General sin autoría local
registrada, el menú queda deshabilitado. Los demás participantes conservan el
original. En chats adicionales, la acción se aplica al registro del chat local
correspondiente.

Véase también [Persistencia](05-db.md) y [Procesamiento de imágenes](08-chat_image.md).

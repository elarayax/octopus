# Historial de cambios de Octopus

Cambios incorporados en `feature/asilva-ops` durante noviembre y diciembre de
2026. Las fechas corresponden a los commits de la rama.

## Noviembre de 2026

### 22 de noviembre · Sonidos por canal

- Se agregó la configuración de sonidos por canal y por usuario, con
  persistencia en SQLite y carga de archivos MP3 locales desde mods.
- Se incorporaron validaciones y pruebas para las preferencias y los archivos.
  La configuración y la carga son la base del trabajo de sonidos personalizados.

Commit `b466d80`. Véase [Canales y notificaciones](12-canales-y-notificaciones.md).

## Diciembre de 2026

### 6 de diciembre · Renovación de la interfaz

- Se reorganizó la pantalla principal, con accesos laterales y un panel fijo
  para voz. Se actualizaron la tipografía y los estilos del chat.
- Se recuperó el flujo para agregar canales por código, copiar el código propio,
  filtrar por nombre y abandonar canales externos con confirmación.
- Se adaptaron los controles de presencia, los avatares y el área de escritura
  al diseño de escritorio.

Commit `bff3ce2`.

### 7 de diciembre · Salas de voz y configuración de canales

- Se incorporaron las vistas de amigos, perfil y mensajes directos, y se
  ampliaron los controles de navegación lateral.
- Se añadieron formularios de administración y creación rápida de salas de voz
  y chats de texto, incluidos sus ajustes de acceso, capacidad y visibilidad.
- La llamada incorporó controles de cámara, pantalla, micrófono y audio,
  indicadores de actividad y estados de silencio y ensordecimiento.
- Se ajustó el área audiovisual para centrar la transmisión y conservar el
  nombre del participante al redimensionar el chat.

Commit `633566e`. Véase [Administración y voz](14-administracion-y-voz.md).

### 7 de diciembre · Historial, adjuntos y moderación

- Se añadió el panel derecho plegable y fijable, junto con el menú de miembros,
  la asignación de roles y las acciones de moderación de voz.
- Se incorporaron chats de texto adicionales con catálogo, permisos de contenido
  e historiales locales independientes.
- Se agruparon los mensajes consecutivos por autor y se añadieron rol y hora,
  enlaces destacados, búsqueda e historial compartido por tipo de contenido.
- Se incorporaron adjuntos por clip, arrastre y pegado, además del visor centrado
  de imágenes con descarga y cierre.
- Se habilitaron la edición y la eliminación local de mensajes propios.

Commit `a748eb0`. Véase [Chat e historial compartido](13-chat-e-historial.md)
y [Administración y voz](14-administracion-y-voz.md).

# Historial de cambios de Octopus

Cambios de Octopus durante noviembre y diciembre de 2026. Las entradas con
commit identifican cambios registrados en Git. Las entradas locales describen
el trabajo de la rama activa antes de su publicación.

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

### 26 de diciembre · Administración persistente y mensajes directos (local)

- Se guardan la configuración de administración, los roles, las salas, los chats,
  las invitaciones y la actividad del canal en SQLite.
- Se incorporaron validaciones de acceso en el anfitrión y permisos de publicación
  de voz, cámara y pantalla al emitir autorizaciones de LiveKit.
- Los chats administrados consultan el historial del anfitrión y separan sus
  mensajes de las conversaciones directas.
- Se ajustó la bandeja de mensajes directos para conservar envíos pendientes y
  asociar el historial a cada contacto.

La administración delegada y la transferencia de propiedad siguen pendientes.
La primera asociación de una clave remota al código requiere confianza en el
primer contacto. Véase [Administración y voz](14-administracion-y-voz.md).

### 26 de diciembre · Integración de arreglos generales (local)

- Se adaptó la sincronización de historial de `arreglos_generales` a la rama
  `codex/prueba-livekit`, con identificadores por mensaje y paginación por canal.
- Se añadieron fragmentos para páginas grandes y deduplicación al guardar.
  Los mensajes anteriores reciben identificadores derivados de sus datos.
- El frontend descarta eventos de otros canales y conserva mensajes recibidos
  durante la carga del historial.
- Se mantuvieron LiveKit y la interfaz actual. No se incorporó el transporte de
  audio anterior ni se reemplazó la interfaz completa por la de la rama externa.
- Pasaron las pruebas Go en una copia aislada y la compilación del frontend.
  La comunicación multimedia entre equipos queda pendiente de una prueba real.

Origen de la corrección de sincronización: `d3e6fcc` en
`arreglos_generales`. La integración local es selectiva y aún no tiene commit.
Véanse [Chat e historial](13-chat-e-historial.md) y [WebRTC](04-webrtc.md).

### 26 de diciembre · Estabilización de admisión de voz entre canales

- Cada solicitud de credenciales y admisión tiene un identificador propio.
  Las respuestas se vinculan al canal, sala y conexión P2P correspondientes.
- Se cancelan solicitudes pendientes al desconectarse el anfitrión o cambiar
  de canal. El anfitrión responde cuando se supera el límite de solicitudes
  rápidas y admite ráfagas pequeñas de solicitudes legítimas.
- Se comprueba el envío P2P y se libera la sesión de LiveKit al fallar la
  conexión. El SDK permite un reintento inicial.
- Las pruebas locales con tres clientes Pion verificaron admisión simultánea,
  límite de capacidad y reingreso tras liberar reservas. La compilación del
  frontend y las pruebas Go focalizadas finalizaron correctamente.
- Quedan pendientes las pruebas multimedia entre dispositivos y redes reales.
  El emisor compartido y LiveKit accesible siguen siendo requisitos del anfitrión.

Se mantiene la propiedad del canal. El anfitrión temporal se evaluó como
posible evolución y queda pendiente de definir delegación y autorización.
Véase [LiveKit beta](16-livekit-beta.md).

# Navegación, administración de canales y voz

## Espacios y navegación

`MainLayout.jsx` reúne canales, amigos, perfil, mensajes directos, mods, ayuda
y configuración. La navegación lateral se expande desplazando el área central.
El panel derecho de un canal contiene sus salas de voz, chats y miembros. El
usuario puede fijarlo o mostrarlo al pasar el puntero. La división entre voz y
chat se puede redimensionar. Ocultar el chat deja más espacio a la llamada.

En Canales se puede buscar por nombre, agregar un canal por código y copiar
el código personal. Abandonar un canal externo requiere confirmación. Las
vistas de amigos y mensajes directos forman parte del diseño de la interfaz.
La vista de mensajes directos conserva el compositor deshabilitado.

## Administración

Desde el canal propio, los accesos de creación abren los formularios de salas
de voz o chats de texto. El panel agrupa la identidad del canal, los espacios,
los miembros, los roles, la privacidad, las invitaciones y la actividad.
La capacidad de voz admite de 1 a 10 participantes y parte de 6.
La interfaz ofrece acceso público, privado y visible con acceso restringido.

| Archivo | Responsabilidad |
|---------|-----------------|
| `channel_admin.go` | Valida y guarda la configuración del propietario, roles y permisos por espacio. |
| `channel_admission.go` | Comprueba invitaciones, estado de miembros y claves fijadas en el primer contacto. |
| `voice_spaces.go` y `shared_voice.go` | Publican salas y aplican acceso, cupo y permisos al autorizar LiveKit. |
| `member_moderation.go` | Coordina las acciones de moderación disponibles en el anfitrión. |
| `text_chats.go` y `channel_admin_text.go` | Guardan el catálogo y los mensajes y atienden solicitudes autorizadas de otros participantes. |

La configuración se guarda en SQLite por código de canal y propietario.
Los permisos combinan el rol del miembro con las restricciones del espacio.
La vista previa de roles no concede permisos. Los controles de voz de LiveKit
limitan las fuentes de publicación autorizadas por el emisor de tokens.
Las invitaciones tienen vencimiento, límite de usos y revocación.

El propietario puede administrar su canal desde el backend local. Para un canal
administrado, el anfitrión verifica la firma de la oferta y conserva la clave
pública del primer contacto. El código heredado de seis caracteres no acredita
por sí solo la identidad: la primera asociación requiere confianza. La gestión
delegada y la transferencia de propiedad siguen pendientes. Los bots del canal
personal son una simulación de interfaz.

## Llamadas y presencia

Los controles de llamada permiten silenciar el micrófono, ensordecer el audio,
compartir pantalla, elegir cámara y desconectarse. Los ajustes de micrófono y
volúmenes se abren desde el panel fijo de voz. Durante una transmisión, los
participantes sin vídeo ocupan una columna compacta y la vista principal se
adapta al espacio disponible.

El indicador de actividad ilumina el avatar al hablar. Los iconos de silencio
y ensordecimiento aparecen en la vista de participantes. En llamada, ensordecer
establece «Ocupado». Cinco minutos con el micrófono silenciado cambian
«Disponible» a «Ausente».
La lista de salas muestra la ocupación y el límite de cada una.

Véase también [Audio](06-audio.md) y [Canales y notificaciones](12-canales-y-notificaciones.md).

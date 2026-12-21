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

Desde el canal propio, los accesos de creación abren directamente los
formularios de salas de voz o chats de texto. El panel de administración agrupa
la edición de la identidad del canal, los espacios y la configuración de
miembros. La creación de salas contempla nombre, descripción, capacidad, icono
y visibilidad. Los modos de acceso distinguen salas públicas, privadas, visibles
con acceso restringido y ocultas.

| Archivo | Responsabilidad |
|---------|-----------------|
| `voice_spaces.go` | Publica el catálogo de voz y valida admisión, capacidad y acceso. |
| `member_moderation.go` | Difunde roles y coordina acciones del anfitrión como mover, silenciar, desconectar o expulsar. |
| `text_chats.go` | Guarda el catálogo propio y los historiales de los chats de texto adicionales en SQLite. |

El panel incluye opciones de administración que todavía son de interfaz.
Las salas de voz publicadas por el anfitrión son de sesión, mientras que los
chats de texto adicionales persisten en el equipo propietario. Los dos bots
del canal personal son participantes simulados para revisar el diseño.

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

# Beta audiovisual con LiveKit

**Unirse a voz** solicita acceso automáticamente y abre la sala de LiveKit dentro de Octopus. Allí se controla el micrófono, la cámara y la pantalla compartida. Varios participantes pueden publicar pistas en la misma sala. **Iniciar servidor** se usa para el flujo de canales y chat P2P.

Cada canal personal nuevo empieza como **Canal personal**, con el subtítulo **Texto y voz en vivo**, el chat **General**, una sala pública **Canal de voz** con cupo de seis y un listado de personas en línea. En desarrollo, `VITE_OCTOPUS_VOICE_PREVIEW_BOTS=1` habilita los participantes simulados para pruebas de interfaz.

## Prueba con cinco equipos en redes distintas

El anfitrión inicia el servidor de su canal de Octopus y comparte el ID. Los invitados instalan o compilan la misma versión, agregan el ID desde **Canales** y conectan al canal. El anfitrión comparte el catálogo de salas por la conexión de Octopus y autoriza la entrada cuando alguien pulsa **Unirse a voz**. Todos entran en la misma sala de LiveKit. Los invitados no configuran URLs, claves ni servidores de LiveKit.

### Preparación del anfitrión

1. Aloja una instalación compartida de LiveKit accesible desde internet, con una dirección `wss://`, un certificado válido y conectividad WebRTC. Para redes restrictivas, prepara también TURN. Consulta el [despliegue de LiveKit](https://docs.livekit.io/transport/self-hosting/deployment/) y sus [puertos](https://docs.livekit.io/transport/self-hosting/ports-firewall/). Una instalación puede servir a varios canales.
2. En el equipo anfitrión, instala las dependencias con `npm --prefix frontend ci`. Abre PowerShell desde la raíz de Octopus y define las variables para iniciar el emisor privado:

   ```powershell
   $env:LIVEKIT_URL = 'wss://voz.example.com'
   $env:LIVEKIT_API_KEY = '<clave de LiveKit>'
   $env:LIVEKIT_API_SECRET = '<secreto de LiveKit>'
   $env:OCTOPUS_VOICE_ISSUER_KEY = node -p "require('node:crypto').randomBytes(32).toString('hex')"
   node frontend/scripts/livekit-shared-issuer.mjs
   ```

3. Inicia Octopus en otra terminal con el mismo valor de `OCTOPUS_VOICE_ISSUER_KEY`. El emisor escucha únicamente en `127.0.0.1:7892`. Conserva las claves fuera de Git. Mantén Octopus y el emisor abiertos durante la prueba. Si varios usuarios quieren alojar sus propios canales usando este modo, cada anfitrión necesita acceso a un emisor preparado con su instalación autorizada.
4. En Octopus, abre tu canal personal, pulsa **Iniciar servidor** y copia su ID. Cada invitado agrega ese ID y se conecta al canal antes de usar **Unirse a voz**.

La conexión de canales y chat sigue usando la señalización y WebRTC P2P de Octopus. Si alguna red no permite establecer esa conexión por STUN, configura un servicio TURN para Octopus mediante `OCTOPUS_TURN_URL`, `OCTOPUS_TURN_USERNAME` y `OCTOPUS_TURN_PASSWORD` en los equipos que lo requieran. El TURN de LiveKit resuelve la conectividad de la llamada. La presencia y los permisos de Octopus por código P2P se usan aquí para una beta de confianza. Una distribución pública requiere autenticación verificable de participantes.

### Criterios para dar por aprobada la prueba

- El anfitrión y cuatro invitados usan cinco equipos y cinco redes. Cada invitado agrega el mismo ID y recibe el catálogo real. Las salas privadas aparecen únicamente a los autorizados.
- Los cinco se unen a la misma sala y se oyen entre sí. Dos personas comparten pantalla simultáneamente y las demás pueden ver ambas transmisiones.
- Un invitado sale, vuelve a entrar y recupera el audio. Al entrar a una segunda sala, recibe únicamente las pistas de esa sala.
- Si se impide el acceso, comprueba por separado si el equipo pudo conectar con el canal P2P y si, después de recibir su catálogo, pudo entrar a LiveKit.

## Emisor HTTPS alternativo

La compilación de Octopus necesita `VITE_OCTOPUS_LIVEKIT_TOKEN_ENDPOINT`, con la dirección HTTPS del servicio de autorización. Cada participante usa el mismo entorno. La aplicación obtiene la URL de LiveKit y el token al pulsar **Unirse a voz**.

El servicio recibe `POST` con `{"room_name":"octopus-beta-ABC234-general"}` y devuelve `{"server_url":"wss://…","participant_token":"…"}`. Debe autenticar la sesión solicitante, comprobar la pertenencia al canal y el acceso a la sala, determinar la identidad del participante y emitir un token de corta duración limitado a esa sala. El código del canal identifica el destino y nunca acredita una identidad. Si el servicio tiene otro origen, debe permitir el origen exacto de Octopus y el uso de credenciales.

Las claves de LiveKit permanecen en el servicio de autorización. Este servicio debe conceder suscripción y habilitar las fuentes de publicación permitidas para cada usuario: micrófono, cámara y pantalla. Debe configurar el cupo de la sala al crearla, por ejemplo seis participantes en Sala general. El número mostrado dentro de la sala corresponde a los participantes observados por la sesión de LiveKit.

El script de invitaciones queda disponible para pruebas operativas externas con tokens. Octopus usa el emisor configurado al pulsar **Unirse a voz**.

Para habilitar **Agregar amigo** en el menú de voz, el servicio debe incluir el código personal de Octopus como atributo de participante `octopus_user_code` en el token, a partir de la cuenta autenticada.

## Comprobación entre equipos

Abre el mismo canal y sala en dos equipos, activa micrófono y cámara en ambos y comparte una ventana desde cada equipo. Comprueba que ambas transmisiones se reproduzcan y se retiren al dejar de compartir. Repite con seis participantes y verifica el rechazo de una séptima conexión. Comprueba también una segunda sala para validar que sus participantes y pistas queden aislados.

## Prueba en un solo PC

1. Clona Octopus en Windows x64 y arranca el proyecto con `wails dev`.
2. Selecciona una sala y pulsa **Unirse a voz**. El entorno de desarrollo reutiliza el LiveKit local si está disponible. Si hace falta, descarga la versión fijada desde GitHub, verifica el SHA-256 y arranca el servidor de forma automática.
3. Para desactivar esta preparación, define `VITE_OCTOPUS_LIVEKIT_LOCAL=0` en `frontend/.env.development.local`. Si configuras `VITE_OCTOPUS_LIVEKIT_TOKEN_ENDPOINT`, Octopus usa ese servicio compartido.

El emisor local de Vite funciona en desarrollo para el canal personal. Para pruebas con equipos remotos usa la configuración compartida descrita arriba.

## Lista de comprobación con varios equipos

Cuando haya participantes disponibles, ejecutar primero con dos y después con tres equipos. Registrar los resultados por separado para la conexión de Octopus y la de LiveKit.

1. Conectar todos al mismo ID y seleccionar la misma sala. Verificar el catálogo y que cada persona vea a las demás una sola vez.
2. Activar el micrófono de cada participante y comprobar audio en ambos sentidos. Probar silencio y ensordecimiento, verificando también los indicadores de los demás.
3. Salir de voz y comprobar que se actualice la lista. Volver a entrar y repetir en otra sala para comprobar el aislamiento.
4. Interrumpir brevemente la red de un participante y comprobar la reconexión, la presencia y la recuperación del audio.
5. Repetir desde redes distintas. Si falla, distinguir autorización, señalización P2P y transporte multimedia de LiveKit. Registrar estado ICE, pérdida de paquetes y latencia sin guardar tokens ni claves.
6. Detener por separado el anfitrión de Octopus, el emisor y el servidor LiveKit durante una prueba controlada. Registrar qué conexiones existentes continúan y qué nuevas entradas fallan.

## Compatibilidad con administración y sincronización

La integración de `arreglos_generales` conservó LiveKit para voz, cámara y
pantalla. La paginación del historial de texto utiliza el canal de datos de
Octopus y funciona independientemente de las pistas multimedia.

En canales administrados, el anfitrión valida el acceso a la sala y el emisor
limita las fuentes de publicación incluidas en el token. Los permisos de
administración y la sincronización del catálogo se describen en
[Administración y voz](14-administracion-y-voz.md).

Las pruebas automatizadas de Go y la compilación del frontend pasaron en la
integración local. Queda pendiente verificar audio, vídeo y pantalla entre
equipos reales en redes distintas.

## Admisión y recuperación entre canales

Las solicitudes de credenciales y de entrada tienen identificadores
independientes. Octopus comprueba el anfitrión, el canal de datos y la sala al
recibir cada respuesta. Al cambiar de canal o perder la conexión con el
anfitrión, las solicitudes pendientes se cancelan.

La solicitud de credenciales vence a los 8 segundos y la admisión a los 4.
El anfitrión limita ráfagas de solicitudes de credenciales y comunica el
rechazo. LiveKit permite un reintento inicial y libera la sesión si falla.
El usuario puede volver a intentar desde la sala.

El anfitrión conserva la autoridad de admisión. Si se desconecta, los nuevos
ingresos requieren que vuelva a estar disponible. Las pistas ya conectadas
dependen de que LiveKit permanezca operativo. No hay transferencia automática
de autoridad.

Las pruebas locales con tres clientes Pion comprobaron admisiones simultáneas,
rechazo por cupo y reingreso después de liberar reservas. Estas pruebas
transportaron datos P2P y no audio ni vídeo de LiveKit. Sigue pendiente la
prueba multimedia entre equipos independientes.

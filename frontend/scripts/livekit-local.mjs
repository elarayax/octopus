import { randomUUID } from 'node:crypto';
import { AccessToken, RoomConfiguration, TrackSource } from 'livekit-server-sdk';
import { startLiveKitLocal } from './start-livekit-local.mjs';

const loopbacks = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function liveKitLocal() {
  let startup;
  return {
    name: 'octopus-livekit-local',
    apply: 'serve',
    configureServer(server) {
      const prepareServer = async () => {
        startup ??= startLiveKitLocal().finally(() => { startup = undefined; });
        await startup;
      };
      server.middlewares.use('/__octopus/livekit-token', async (request, response) => {
        const send = (status, payload) => {
          response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          response.end(JSON.stringify(payload));
        };
        const host = request.headers.host ?? '';
        const origin = request.headers.origin;
        if (!loopbacks.has(request.socket.remoteAddress) ||
          !/^(wails\.localhost|localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) ||
          (origin && origin !== `http://${host}`) || request.headers['sec-fetch-site'] === 'cross-site') {
          send(403, { error: 'Disponible solo en el equipo local.' });
          return;
        }
        // El servidor de recursos de Wails solo reenvía GET a Vite.
        if (request.method !== 'GET') {
          send(405, { error: 'Usa GET.' });
          return;
        }
        if (request.headers['x-octopus-local'] !== '1') {
          send(403, { error: 'Solicitud local inválida.' });
          return;
        }
        const roomName = new URL(request.url, 'http://localhost').searchParams.get('room_name');
        if (!roomName || !/^octopus-beta-[A-Z0-9]{6}-[a-zA-Z0-9_-]{1,80}$/.test(roomName)) {
          send(400, { error: 'Sala inválida.' });
          return;
        }

        try {
          await prepareServer();
          const token = new AccessToken('devkey', 'secret', { identity: randomUUID(), name: 'Octopus local', ttl: '10m' });
          token.roomConfig = new RoomConfiguration({ name: roomName, maxParticipants: 6 });
          token.addGrant({
            room: roomName, roomJoin: true, canSubscribe: true, canPublish: true, canPublishData: false,
            canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE],
          });
          send(200, { server_url: 'ws://127.0.0.1:7880', participant_token: await token.toJwt() });
        } catch (error) {
          server.config.logger.error(`LiveKit local: ${error.stderr || error.message}`);
          send(503, { error: 'No se pudo iniciar LiveKit local. Revisa la terminal de desarrollo.' });
        }
      });
    },
  };
}

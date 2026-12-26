import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { AccessToken, RoomConfiguration, TrackSource } from 'livekit-server-sdk';

const { OCTOPUS_VOICE_ISSUER_KEY: issuerKey, LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
const serverUrl = new URL(LIVEKIT_URL ?? 'http://localhost');
if (serverUrl.protocol !== 'wss:' || serverUrl.username || serverUrl.password ||
    !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || !issuerKey || issuerKey.length < 32) {
  throw new Error('Configura LIVEKIT_URL (wss), LIVEKIT_API_KEY, LIVEKIT_API_SECRET y OCTOPUS_VOICE_ISSUER_KEY (mínimo 32 caracteres).');
}
const expectedAuthorization = Buffer.from(`Bearer ${issuerKey}`);

createServer(async (request, response) => {
  const send = (status, payload) => {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(payload));
  };
  const authorization = Buffer.from(request.headers.authorization ?? '');
  if (request.method !== 'POST' || request.url !== '/token') return send(404, {});
  if (authorization.length !== expectedAuthorization.length ||
      !timingSafeEqual(authorization, expectedAuthorization)) return send(403, {});

  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 4096) return send(413, {});
      chunks.push(chunk);
    }
    const { room, identity, name, limit, microphone, screen, camera } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (typeof room !== 'string' || !/^octopus-beta-[A-Z0-9]{6}-[a-zA-Z0-9_-]{1,80}$/.test(room) ||
        typeof identity !== 'string' || !/^[A-Z0-9]{6}$/.test(identity) ||
        !Number.isInteger(limit) || limit < 1 || limit > 10) return send(400, {});

    const token = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity, name: typeof name === 'string' ? name.slice(0, 80) : identity, ttl: '2m',
      attributes: { octopus_user_code: identity },
    });
    token.roomConfig = new RoomConfiguration({ name: room, maxParticipants: limit });
    const sources = [
      ...(microphone === true ? [TrackSource.MICROPHONE] : []),
      ...(camera === true ? [TrackSource.CAMERA] : []),
      ...(screen === true ? [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] : []),
    ];
    token.addGrant({
      room, roomJoin: true, canSubscribe: true, canPublish: sources.length > 0, canPublishData: false,
      ...(sources.length ? { canPublishSources: sources } : {}),
    });
    send(200, { server_url: serverUrl.href, participant_token: await token.toJwt() });
  } catch {
    send(400, {});
  }
}).listen(7892, '127.0.0.1', () => console.log('Emisor de voz de Octopus disponible en 127.0.0.1:7892.'));

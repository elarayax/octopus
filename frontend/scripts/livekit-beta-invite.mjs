import { AccessToken, RoomConfiguration, TrackSource } from 'livekit-server-sdk';

const { LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
const [room, identity, ...nameParts] = process.argv.slice(2);

if (!LIVEKIT_API_KEY || !LIVEKIT_API_SECRET || !/^octopus-beta-[A-Z0-9]{6}-(general|[a-f0-9-]{36})$/.test(room ?? '') ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(identity ?? '')) {
  console.error('Configura LIVEKIT_API_KEY y LIVEKIT_API_SECRET en la máquina del operador. Uso: node scripts/livekit-beta-invite.mjs <sala> <identidad> [nombre]');
  process.exitCode = 1;
} else {
  const invitation = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
    identity,
    name: nameParts.join(' ') || identity,
    ttl: '1h',
  });

  invitation.roomConfig = new RoomConfiguration({ name: room, maxParticipants: 6 });
  invitation.addGrant({
    room,
    roomJoin: true,
    canSubscribe: true,
    canPublish: true,
    canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE],
    canPublishData: false,
  });
  console.log(await invitation.toJwt());
}

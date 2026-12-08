export function VoiceStatus({ count, limit }) {
  return <span className="voice-status"><span aria-hidden="true">· </span>{count}/{limit} usuarios</span>;
}

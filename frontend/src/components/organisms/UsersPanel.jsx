import { StatusDot } from '../atoms';
import { VoicePresenceDot } from './VoiceDock';

function UserRow({ user, localVoicePresence }) {
  const voicePresence = user.self ? localVoicePresence : user.voiceStatus;
  return (
    <li className="users-panel__row">
      {user.avatar ? (
        <img className="users-panel__avatar" src={user.avatar} alt="" />
      ) : (
        <span className="users-panel__avatar users-panel__avatar--placeholder" aria-hidden="true">
          {(user.name || '?').charAt(0).toUpperCase()}
        </span>
      )}
      <span className="users-panel__name" title={user.name}>
        {user.name}
        {user.self && <em className="users-panel__you">(tú)</em>}
      </span>
      <span className="users-panel__status" title={voicePresence ? undefined : 'En línea'}>
        {voicePresence ? <VoicePresenceDot status={voicePresence} /> : <StatusDot tone="success" />}
      </span>
    </li>
  );
}

export function UsersPanel({ users, localVoicePresence }) {
  const connected = users.filter((user) => user.online);

  return (
    <div className="panel users-panel">
      <h2 className="users-panel__title channel-section__heading" id="channel-users-heading">
        Conectados <span>{connected.length}</span>
      </h2>
      {connected.length === 0 ? (
        <p className="users-panel__empty">Sin usuarios conectados.</p>
      ) : (
        <ul className="users-panel__list">
          {connected.map((u, i) => (
            <UserRow key={`${u.name}-${i}`} user={u} localVoicePresence={localVoicePresence} />
          ))}
        </ul>
      )}
    </div>
  );
}

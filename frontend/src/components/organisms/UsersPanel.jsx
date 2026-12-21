import { useId } from 'react';
import { Button } from '../atoms';
import { AnchoredPopover } from '../atoms/AnchoredPopover';
import { messagesIcon } from '../atoms/navigationIcons';
import { PeerAvatar } from './FriendsView';
import { audioOffStroke, headphonesIcon, microphoneIcon } from './VoiceDock';

function MenuSymbol({ path }) {
  return <svg className="member-menu__icon" viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg>;
}

function MemberSignals({ user, showConnection }) {
  const signals = [
    [user.voiceStatus && user.speaking && !user.voiceMuted && !user.voiceDeafened && !user.adminMuted && !user.adminDeafened, 'Hablando', 'M4 10v4m4-7v10m4-14v18m4-14v10m4-7v4', 'speaking'],
    [user.voiceMuted, 'Micrófono silenciado por el usuario', microphoneIcon + audioOffStroke],
    [user.voiceDeafened, 'Audio ensordecido por el usuario', headphonesIcon + audioOffStroke],
    [user.adminMuted, 'Micrófono silenciado por el propietario', microphoneIcon + audioOffStroke, 'moderated'],
    [user.adminDeafened, 'Audio ensordecido por el propietario', headphonesIcon + audioOffStroke, 'moderated'],
  ];
  return <span className="member-signals">
    {showConnection && <span className="member-connection" role="img" data-voice={Boolean(user.voiceStatus)}
      aria-label={user.voiceStatus ? 'Conectado a voz' : 'Conectado al servidor, fuera de voz'}
      title={user.voiceStatus ? 'Conectado a voz' : 'Conectado al servidor, fuera de voz'} />}
    {signals.map(([visible, label, path, tone]) => visible && (
      <svg key={label} viewBox="0 0 24 24" role="img" aria-label={label} data-tone={tone}><title>{label}</title><path d={path} /></svg>
    ))}
  </span>;
}

function MemberMenu({ user, roles, rooms, onAssign, onModerate, onDirect, contextTarget }) {
  const canManage = !user.self && Boolean(user.code && onAssign);
  const canModerate = canManage && Boolean(onModerate) && user.online;
  const label = 'Opciones de ' + user.name;
  const destinations = rooms.filter((room) => room.id !== (user.voiceSpace || '') &&
    (!room.access || room.access === 'Público' || room.users?.split(',').some((code) => code.trim() === user.code)));
  return (
    <AnchoredPopover label={label} trigger="⋮" triggerClassName="context-icon-button" className="member-menu" contextTarget={contextTarget}>
      {(close) => <>
        <header><strong>{user.name}</strong><small style={{ color: user.role?.color }}>{user.role?.name}</small></header>
        <div className="member-menu__group">
          <details><summary><MenuSymbol path="M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 20a8 5 0 0 1 16 0Z" />Ver perfil</summary>
            <div className="member-menu__profile"><PeerAvatar user={user} /><span>{user.name}<small>{user.code || 'Perfil local'}</small></span></div>
          </details>
          {onDirect && !user.self && user.code && <Button size="sm" variant="ghost" onClick={() => { close(); onDirect(user.code); }}><MenuSymbol path={messagesIcon} />Abrir mensaje directo</Button>}
          <details><summary><MenuSymbol path="M12 3l8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6l8-3Z" />Consultar roles</summary><p>{user.role?.name || 'Miembro'}</p></details>
        </div>
        {canManage && <div className="member-menu__group">
          <details><summary>Asignar o cambiar rol</summary>
            {roles.filter(({ id }) => id !== 'owner').map((role) => (
              <Button key={role.id} size="sm" variant="ghost" disabled={user.role?.id === role.id} onClick={() => { close(); onAssign(user, role.id); }}>{role.name}</Button>
            ))}
          </details>
          {user.role?.id !== 'member' && <Button size="sm" variant="ghost" onClick={() => { close(); onAssign(user, 'member'); }}>Retirar rol</Button>}
        </div>}
        {canModerate && user.voiceStatus && <div className="member-menu__group">
          <details><summary>Mover a otro canal de voz</summary>
            {destinations.map((room) => (
              <Button key={room.id} size="sm" variant="ghost" disabled={room.count >= room.limit} onClick={() => { close(); onModerate(user, 'move', room.id); }}>{room.name}</Button>
            ))}
            {!destinations.length && <p>Sin otros canales de voz disponibles.</p>}
          </details>
          <Button size="sm" variant="ghost" onClick={() => { close(); onModerate(user, user.adminMuted ? 'unmute' : 'mute'); }}><MenuSymbol path={microphoneIcon + (user.adminMuted ? '' : audioOffStroke)} />{user.adminMuted ? 'Retirar silenciamiento' : 'Silenciar micrófono'}</Button>
          <Button size="sm" variant="ghost" onClick={() => { close(); onModerate(user, user.adminDeafened ? 'undeafen' : 'deafen'); }}><MenuSymbol path={headphonesIcon + (user.adminDeafened ? '' : audioOffStroke)} />{user.adminDeafened ? 'Retirar ensordecimiento' : 'Ensordecer usuario'}</Button>
          <Button size="sm" variant="ghost" onClick={() => { close(); onModerate(user, 'disconnect'); }}>Desconectar de voz</Button>
        </div>}
        {canModerate && <details className="member-menu__group member-menu__danger">
          <summary>Expulsar del servidor</summary>
          <p>¿Expulsar a {user.name} del servidor?</p>
          <Button size="sm" variant="danger" onClick={() => { close(); onModerate(user, 'kick'); }}>Confirmar expulsión</Button>
        </details>}
      </>}
    </AnchoredPopover>
  );
}

export function UsersPanel({ users, rooms = [], roles = [], onAssign, onModerate, onDirect, onManage, full = false }) {
  const headingId = useId();
  const displayed = full ? users : [...users].sort((a, b) => Number(b.online) - Number(a.online));
  const connectedCount = users.filter((user) => user.online && !user.simulated).length;

  return (
    <section className="users-panel" aria-labelledby={headingId}>
      {!full && <div className="channel-admin-context-heading">
        <h2 className="channel-section__heading" id={headingId}>Personas <span>{connectedCount} en línea</span></h2>
        {onManage && <Button className="context-icon-button" size="sm" variant="ghost" title="Administrar miembros" aria-label="Administrar miembros" onClick={onManage}>⋮</Button>}
        {onManage && <AnchoredPopover label="Opciones de personas" className="member-menu" contextTarget=".users-panel">
          {(close) => <Button size="sm" variant="ghost" onClick={() => { close(); onManage(); }}>Administrar miembros</Button>}
        </AnchoredPopover>}
      </div>}
      {full && <h3 id={headingId}>Miembros del canal</h3>}
      {!displayed.length && <p className="users-panel__empty">Sin usuarios para mostrar.</p>}
      <ul className="users-panel__list">
        {displayed.map((user) => {
          const room = user.voiceStatus && rooms.find(({ id }) => id === (user.voiceSpace || ''));
          return (
            <li className="member-row" key={user.code || (user.self ? 'self' : user.name)}>
              <PeerAvatar user={user} />
              <span className="member-row__identity">
                <strong title={user.name}>{user.name}{user.self && ' (tú)'}</strong>
                <small style={{ color: user.role?.color }}>{user.simulated ? 'Simulación' : user.role?.name}</small>
                {(full || !user.online) && <small>{user.online ? room?.name || 'En línea · Fuera de voz' : 'Desconectado'}</small>}
              </span>
              {user.online && <MemberSignals user={user} showConnection={full} />}
              {!user.simulated && <MemberMenu user={user} roles={roles} rooms={rooms} onAssign={onAssign} onModerate={onModerate} onDirect={onDirect}
                contextTarget={full ? undefined : '.member-row'} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

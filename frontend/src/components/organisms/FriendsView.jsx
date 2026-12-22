import { Button, Input } from '../atoms';

export function getPresence(user) {
  if (!user.online) return 'offline';
  if (user.voiceStatus === 'away') return 'away';
  return 'online';
}

const presenceLabels = { online: 'En línea', away: 'Ausente', offline: 'Desconectado' };

export function PeerAvatar({ user }) {
  return (
    <span className="friends-identity__avatar" data-presence={getPresence(user)} aria-hidden="true">
      {user.avatar ? <img src={user.avatar} alt="" /> : (user.name || '?').charAt(0).toUpperCase()}
    </span>
  );
}

function FriendIdentity({ user, compact = false }) {
  const presence = getPresence(user);
  return (
    <div className="friends-identity" data-presence={presence}>
      <PeerAvatar user={user} />
      <div className="friends-identity__text">
        <strong>{user.name || 'Sin nombre'}</strong>
        {!compact && <span>{presenceLabels[presence]} · {user.self ? 'Tu equipo' : 'Contacto P2P'}</span>}
        <small>{[user.code, user.self ? 'Local' : 'P2P'].filter(Boolean).join(' · ')}</small>
      </div>
    </div>
  );
}

function FriendList({ users }) {
  return (
    <ul className="friends-list">
      {users.map((user) => (
        <li key={user.self ? 'self' : user.code}><FriendIdentity user={user} compact /></li>
      ))}
    </ul>
  );
}

export function FriendsSidebar({ users, search, onSearch, connection }) {
  const connected = users.filter((user) => getPresence(user) === 'online');
  const groups = [
    { label: 'Ausentes', presence: 'away', users: users.filter((user) => getPresence(user) === 'away') },
    { label: 'Desconectados', presence: 'offline', users: users.filter((user) => getPresence(user) === 'offline') },
    { label: 'Solicitudes pendientes', presence: 'pending', users: [] },
  ];

  return (
    <section className="friends-sidebar" aria-labelledby="friends-heading">
      <div className="friends-sidebar__heading">
        <h2 className="workspace-title" id="friends-heading">Amigos</h2>
        <span>{users.length}</span>
      </div>
      <div className="friends-search">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 4 4" />
        </svg>
        <Input type="search" aria-label="Buscar par P2P" placeholder="Buscar par P2P…" value={search} onChange={(event) => onSearch(event.target.value)} />
      </div>
      <div className="friends-sidebar__connected">
        <h3 className="workspace-label">Conectados <span>{connected.length}</span></h3>
        <FriendList users={connected} />
      </div>
      {groups.map((group) => (
        <details className="friends-group" key={group.presence}>
          <summary data-presence={group.presence}>
            <span>{group.label}</span><small>{group.users.length}</small>
          </summary>
          {group.users.length ? <FriendList users={group.users} /> : <p className="workspace-hint">Sin resultados.</p>}
        </details>
      ))}
      {connection && (
        <details className="friends-group">
          <summary>Conexión directa</summary>
          {connection}
        </details>
      )}
    </section>
  );
}

export function FriendsWorkspace({ users }) {
  const groups = [
    { label: 'Conectados', presence: 'online' },
    { label: 'Ausentes', presence: 'away' },
    { label: 'Desconectados', presence: 'offline' },
  ];
  return (
    <main className="friends-workspace" aria-label="Red de Amigos P2P">
      <div className="friends-request">
        <label className="workspace-label">Nombre de usuario<Input placeholder="Ej. Valeria" /></label>
        <label className="workspace-label">Código P2P<Input placeholder="Ej. VLR24P" /></label>
        <Button variant="success" size="sm" disabled>Enviar solicitud</Button>
      </div>
      {groups.map(({ label, presence }) => {
        const contacts = users.filter((user) => getPresence(user) === presence);
        if (!contacts.length) return null;
        return (
          <section key={presence} aria-labelledby={`friends-workspace-${presence}`}>
            <h3 className="workspace-label" id={`friends-workspace-${presence}`}>{label} · {contacts.length}</h3>
            <div className="friends-cards">
              {contacts.map((user) => (
          <article className="friends-card" key={user.self ? 'self' : user.code}>
            <div className="friends-card__heading">
              <FriendIdentity user={user} />
              <span className="friends-card__menu" aria-hidden="true">⋮</span>
            </div>
            <Button size="sm" className="friends-card__action" disabled>Enviar mensaje directo</Button>
          </article>
              ))}
            </div>
          </section>
        );
      })}
      {users.length === 0 && <p className="workspace-hint">Sin coincidencias.</p>}
    </main>
  );
}

import { useState } from 'react';
import { Button, Input } from '../atoms';
import { AnchoredPopover } from '../atoms/AnchoredPopover';

export function friendTag(name) {
  const tag = (name ?? '').trim().toLowerCase().replace(/\s+/g, '_');
  return tag ? `#${tag}` : '';
}

export function friendIdentity({ name, code }) {
  return `${name || 'Sin nombre'}${code ? `#${code}` : ''}`;
}

export function getPresence(user) {
  if (!user.online) return 'offline';
  if (user.voiceStatus === 'away') return 'away';
  return 'online';
}

const presenceLabels = { online: 'En línea', away: 'Ausente', offline: 'Desconectado' };
const contactLabels = { incoming: 'Solicitud recibida', outgoing: 'Solicitud enviada', accepted: 'Amigo', rejected: 'Solicitud rechazada', blocked: 'Bloqueado' };
const contactFeedback = { request: 'Solicitud en cola para entregar.', block: 'Contacto bloqueado.', remove: 'Contacto eliminado de Amigos.' };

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
        <strong>{friendIdentity(user)}</strong>
        {!compact && <span>{presenceLabels[presence]} · {user.self ? 'Tu equipo' : contactLabels[user.status] || 'Contacto conocido'}</span>}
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

export function FriendsSidebar({ users, search, onSearch, pending = [] }) {
  const contacts = users.filter(({ status }) => status !== 'incoming' && status !== 'outgoing');
  const connected = contacts.filter((user) => getPresence(user) === 'online');
  const groups = [
    { label: 'Ausentes', presence: 'away', users: contacts.filter((user) => getPresence(user) === 'away') },
    { label: 'Desconectados', presence: 'offline', users: contacts.filter((user) => getPresence(user) === 'offline') },
    { label: 'Solicitudes pendientes', presence: 'pending', users: pending },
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
    </section>
  );
}

export function FriendsWorkspace({ users, onDirect, onContactAction, ownCode }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const term = name.trim().toLowerCase();
  const matches = term ? users.filter((user) => !user.self &&
    friendIdentity(user).toLowerCase().includes(term)) : users;
  const fullIdentity = name.trim().match(/^(.+?)\s*#\s*([a-z0-9]{6})$/i);
  const target = (code.trim() || fullIdentity?.[2] || '').toUpperCase();
  const canRequest = !busy && /^[A-Z0-9]{6}$/.test(target) && target !== ownCode;
  const act = async (peer, alias, action) => {
    setBusy(true);
    setFeedback('');
    try {
      await onContactAction(peer, alias, action);
      setFeedback(contactFeedback[action]);
    } catch (error) {
      setFeedback(String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="friends-workspace" aria-label="Red de amigos">
      <form className="friends-request" onSubmit={(event) => {
        event.preventDefault();
        if (canRequest) void act(target, users.find((user) => user.code === target)?.name || fullIdentity?.[1] || name, 'request');
      }}>
        <label className="workspace-label">Nombre<Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Nombre#CÓDIGO" /></label>
        <label className="workspace-label">Código de usuario<Input value={code} onChange={(event) => setCode(event.target.value)} placeholder="Ej. VLR24P" maxLength={6} /></label>
        <Button type="submit" variant="success" size="sm" disabled={!canRequest}>Enviar solicitud</Button>
      </form>
      {feedback && <p role="status" className="workspace-hint">{feedback}</p>}
      <div className="friends-cards">
        {matches.map((user) => (
          <article className="friends-card" key={user.self ? 'self' : user.code} onClick={(event) => {
            if (event.target.closest('button, .friends-context-menu')) return;
            event.currentTarget.querySelector('.friends-card__menu')?.click();
          }}>
            <div className="friends-card__heading">
              <FriendIdentity user={user} />
              {!user.self && user.code && <AnchoredPopover label={`Opciones de ${user.name}`} trigger="⋮"
                triggerClassName="friends-card__menu" className="friends-context-menu" contextTarget=".friends-card" anchorContext>
                {(close) => (
                  <>
                    <Button size="sm" disabled={['blocked', 'incoming', 'outgoing'].includes(user.status)} onClick={() => {
                      close();
                      onDirect(user.code);
                    }}>Enviar mensaje directo</Button>
                    <Button size="sm" onClick={() => {
                      close();
                      setCode(user.code);
                      setName(user.name);
                    }}>Usar código</Button>
                    <Button size="sm" disabled={user.status === 'blocked' || busy} onClick={() => {
                      close();
                      void act(user.code, user.name, 'block');
                    }}>Bloquear</Button>
                    <Button size="sm" variant="danger" disabled={user.status === 'blocked' || busy} onClick={() => {
                      close();
                      void act(user.code, user.name, 'remove');
                    }}>Eliminar contacto</Button>
                  </>
                )}
              </AnchoredPopover>}
            </div>
            {term && !user.self && user.code && <Button size="sm" onClick={() => setCode(user.code)}>Usar código {user.code}</Button>}
            {!user.self && user.code && <Button size="sm" className="friends-card__action" disabled={['blocked', 'incoming', 'outgoing'].includes(user.status)} onClick={() => onDirect(user.code)}>Enviar mensaje directo</Button>}
          </article>
        ))}
      </div>
      {matches.length === 0 && <p className="workspace-hint">Sin coincidencias entre tus contactos conocidos.</p>}
    </main>
  );
}

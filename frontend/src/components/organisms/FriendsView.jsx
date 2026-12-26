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

export const friendSections = [
  { id: 'all', label: 'Todos los amigos', title: 'Amigos', subtitle: 'Tu lista de amigos' },
  { id: 'online', label: 'Conectados', title: 'Amigos conectados', subtitle: 'Personas en línea' },
  { id: 'away', label: 'Ausentes', title: 'Amigos ausentes', subtitle: 'Personas con estado ausente' },
  { id: 'offline', label: 'Desconectados', title: 'Amigos desconectados', subtitle: 'Personas fuera de línea' },
  { id: 'pending', label: 'Solicitudes pendientes', title: 'Solicitudes pendientes', subtitle: 'Solicitudes de amistad enviadas y recibidas' },
  { id: 'add', label: 'Agregar amigos', title: 'Agregar amigos', subtitle: 'Busca por nombre o código de usuario' },
];

export function getFriendGroups(users) {
  const contacts = users.filter((user) => !['incoming', 'outgoing'].includes(user.status));
  return {
    all: contacts,
    online: contacts.filter((user) => getPresence(user) === 'online'),
    away: contacts.filter((user) => getPresence(user) === 'away'),
    offline: contacts.filter((user) => getPresence(user) === 'offline'),
    pending: users.filter((user) => ['incoming', 'outgoing'].includes(user.status)),
  };
}

export function FriendsSidebar({ section, onSelect, users = [] }) {
  const groups = getFriendGroups(users);
  return (
    <section className="friends-sidebar" aria-labelledby="friends-heading">
      <div className="friends-sidebar__heading">
        <h2 className="workspace-title" id="friends-heading">Amigos</h2>
      </div>
      <nav className="friends-navigation" aria-label="Secciones de amigos">
        {friendSections.map(({ id, label }) => (
          <button type="button" key={id} className="friends-section-link"
            aria-current={section === id ? 'page' : undefined} onClick={() => onSelect(id)}>
            <span className="friends-section-link__icon" aria-hidden="true">
              {['online', 'away', 'offline'].includes(id) ? <span className={`friends-status-dot friends-status-dot--${id}`} />
                : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  {id === 'pending' ? <path d="M4 5h16v11H9l-5 4V5Z" />
                    : id === 'add' ? <><path d="M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM3 20v-2c0-3 3-5 8-5" /><path d="M18 12v8m-4-4h8" /></>
                      : <><path d="M15 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM3 20v-2c0-3 3-5 8-5" /><path d="M17 5a4 4 0 0 1 0 8m1 2c3 0 4 2 4 5" /></>}
                </svg>}
            </span>
            <span className="friends-section-link__label">{label}</span>
            {groups[id] && <span className="friends-section-link__count">{groups[id].length}</span>}
          </button>
        ))}
      </nav>
    </section>
  );
}

export function FriendsHeader({ section }) {
  const current = friendSections.find(({ id }) => id === section) ?? friendSections[0];
  return (
    <div className="friends-header">
      <h1>{current.title}</h1>
      <p>{current.subtitle}</p>
    </div>
  );
}

const searchLabels = {
  all: 'Buscar amigos', online: 'Buscar amigos conectados',
  away: 'Buscar amigos ausentes', offline: 'Buscar amigos desconectados',
};

function searchWords(value) {
  return (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

function matchesSearch(user, query) {
  const words = searchWords(query);
  const fields = searchWords(`${user.name || ''} ${user.code || ''}`);
  return words.every((word) => fields.some((field) => field.includes(word)));
}

export function FriendsWorkspace({ section, users, onDirect, onContactAction, ownCode, onFind, lookup, listQuery = '', onListQuery }) {
  const [name, setName] = useState(lookup || '');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState(lookup || '');
  const term = query.toLowerCase();
  const groups = getFriendGroups(users);
  const contacts = groups.all;
  const matches = (groups[section] ?? []).filter((user) => !searchLabels[section] || matchesSearch(user, listQuery));
  const results = term ? contacts.filter((user) => !user.self && matchesSearch(user, query)) : [];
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
      {searchLabels[section] && <form className="friends-request friends-list-search" role="search" onSubmit={(event) => {
        event.preventDefault();
        onListQuery(listQuery.trim());
      }}>
        <label className="workspace-label">{searchLabels[section]}
          <Input type="search" value={listQuery} onChange={(event) => onListQuery(event.target.value)} placeholder="Buscar" />
        </label>
        <Button type="submit" variant="success" size="sm" disabled={!listQuery.trim()}>Buscar</Button>
      </form>}
      {section === 'add' && <form className="friends-request" onSubmit={(event) => {
        event.preventDefault();
        setQuery(name.trim());
      }}>
        <label className="workspace-label">Introduce un nombre o código<Input value={name} onChange={(event) => {
          setName(event.target.value);
          setQuery(event.target.value.trim());
        }} placeholder="Nombre o código" /></label>
        <Button type="submit" variant="success" size="sm" disabled={!name.trim()}>Buscar</Button>
      </form>}
      {section === 'add' && term && (
        <div className="friends-cards">
          {results.map((user) => (
            <article className="friends-card" key={user.code}>
              <FriendIdentity user={user} />
              <Button size="sm" disabled={busy || Boolean(user.status && !['rejected', 'removed'].includes(user.status))}
                onClick={() => void act(user.code, user.name, 'request')}>Enviar solicitud</Button>
            </article>
          ))}
          {!results.length && /^[a-z0-9]{6}$/i.test(term) && term.toUpperCase() !== ownCode &&
            <article className="friends-card">
              <strong>{term.toUpperCase()}</strong>
              <Button size="sm" disabled={busy} onClick={() => void act(term.toUpperCase(), term.toUpperCase(), 'request')}>Enviar solicitud</Button>
            </article>}
          {!results.length && !/^[a-z0-9]{6}$/i.test(term) && <p className="workspace-hint">Sin coincidencias entre los contactos conocidos.</p>}
        </div>
      )}
      {feedback && <p role="status" className="workspace-hint">{feedback}</p>}
      {section !== 'add' && <div className="friends-cards">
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
                      onFind(user.code);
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
            {user.status === 'incoming' && <>
              <Button size="sm" disabled={busy} onClick={() => void act(user.code, user.name, 'accept')}>Aceptar</Button>
              <Button size="sm" disabled={busy} onClick={() => void act(user.code, user.name, 'reject')}>Rechazar</Button>
            </>}
            {!user.self && user.code && <Button size="sm" className="friends-card__action" disabled={['blocked', 'incoming', 'outgoing'].includes(user.status)} onClick={() => onDirect(user.code)}>Enviar mensaje directo</Button>}
          </article>
        ))}
      </div>}
      {section !== 'add' && matches.length === 0 && <p className="workspace-hint">{listQuery && searchLabels[section] ? 'Sin coincidencias.' : 'Sin contactos para mostrar.'}</p>}
    </main>
  );
}

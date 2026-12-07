import { Button, Input } from '../atoms';
import { BrowserOpenURL } from '../../../wailsjs/runtime/runtime';
import { ChatInput } from './ChatInput';
import { getPresence, PeerAvatar } from './FriendsView';

const searchPath = 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-2 5 6 6';
const actions = [
  ['Llamada de voz', 'M4 3h4l2 5-3 2a15 15 0 0 0 7 7l2-3 5 2v4c-9 2-19-8-17-17Z'],
  ['Videollamada', 'M3 6h12v12H3zM15 10l6-4v12l-6-4'],
  ['Buscar en el chat', searchPath],
];
const presenceLabels = { online: 'En línea', offline: 'Desconectado', away: 'Ausente' };

function DirectIcon({ path }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d={path} /></svg>;
}

export function DirectMessagesSidebar({ peers, peer, search, onSearch, onSelect }) {
  const term = search.trim().toLowerCase();
  const results = peers.filter(({ name, code }) => [name, code].some((value) => value?.toLowerCase().includes(term)));

  return (
    <section className="direct-sidebar" aria-labelledby="direct-heading">
      <div className="direct-sidebar__heading">
        <h2 id="direct-heading" className="workspace-title">Mensajes</h2>
        <button className="direct-sidebar__add" type="button" disabled aria-label="Nuevo mensaje directo"><DirectIcon path="M12 5v14M5 12h14" /></button>
      </div>
      <div className="friends-search">
        <DirectIcon path={searchPath} />
        <Input type="search" placeholder="Buscar conversación…" aria-label="Buscar conversación" value={search} onChange={(event) => onSearch(event.target.value)} />
      </div>
      <h3 className="workspace-label">Mensajes directos</h3>
      <ul>
        {results.map((contact) => (
          <li key={contact.code}>
            <button className="direct-peer" type="button" aria-pressed={peer?.code === contact.code} onClick={() => onSelect(contact.code)}>
              <PeerAvatar user={contact} />
              <span className="direct-peer__text"><strong>{contact.name}</strong><small>{contact.code}</small></span>
            </button>
          </li>
        ))}
      </ul>
      {!results.length && <p className="workspace-hint">{term ? 'Sin coincidencias.' : 'Todavía no hay contactos P2P.'}</p>}
    </section>
  );
}

export function DirectMessageHeader({ peer }) {
  return (
    <>
      <div className="direct-header">
        {peer && <PeerAvatar user={peer} />}
        <div>
          <div className="direct-header__title">
            <h1>{peer?.name || 'Mensajes directos'}</h1>
            {peer && <span>{presenceLabels[getPresence(peer)]}</span>}
          </div>
          <p>Mensaje directo · P2P WebRTC</p>
        </div>
      </div>
      <div className="direct-header__actions">
        {actions.map(([label, path]) => (
          <Button key={label} size="sm" variant="secondary" aria-label={label} title={label} disabled><DirectIcon path={path} /></Button>
        ))}
      </div>
    </>
  );
}

export function DirectMessageWorkspace({ peer }) {
  return (
    <main className="main-layout__chat direct-workspace" aria-label="Conversación directa">
      <div className="direct-workspace__empty">
        <p>{peer ? 'No hay mensajes directos.' : 'Selecciona un contacto para ver la conversación.'}</p>
      </div>
      <ChatInput disabled placeholder={peer ? `Escribe un mensaje a ${peer.name}…` : 'Escribe un mensaje…'} />
    </main>
  );
}

function collectSharedLinks(messages) {
  const links = new Set();
  for (const { text, kind } of messages) {
    if (kind && kind !== 'text') continue;
    for (const match of text?.match(/https?:\/\/[^\s<>"']+/gi) ?? []) {
      const address = match.replace(/[.,!?;:]+$/, '');
      const url = URL.canParse(address) ? new URL(address) : null;
      if (url && (url.protocol === 'https:' || url.protocol === 'http:')) links.add(url.href);
    }
  }
  return [...links];
}

export function DirectSharedItems({ messages = [] }) {
  const links = collectSharedLinks(messages);
  return (
    <aside className="main-layout__context direct-shared" aria-label="Contenido compartido en la conversación">
      <section className="channel-section">
        <h2 className="channel-section__heading">Imágenes compartidas <span>0</span></h2>
        <p>Sin imágenes compartidas.</p>
      </section>
      <section className="channel-section">
        <h2 className="channel-section__heading">Archivos compartidos <span>0</span></h2>
        <p>Sin archivos compartidos aún.</p>
      </section>
      <section className="channel-section" aria-labelledby="direct-shared-links">
        <h2 id="direct-shared-links" className="channel-section__heading">Enlaces compartidos <span>{links.length}</span></h2>
        {links.length ? (
          <ul className="direct-shared__links">
            {links.map((link) => (
              <li key={link}>
                <a href={link} title={link} onClick={(event) => {
                  event.preventDefault();
                  BrowserOpenURL(link);
                }}>{link}</a>
              </li>
            ))}
          </ul>
        ) : <p>Sin enlaces compartidos aún.</p>}
      </section>
    </aside>
  );
}

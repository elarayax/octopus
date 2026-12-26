import { useCallback, useEffect, useState } from 'react';
import { Button, Input } from '../atoms';
import { BrowserOpenURL, EventsOn } from '../../../wailsjs/runtime/runtime';
import { GetDirectUnread, MarkDirectRead, OpenDirectHistory, OpenDirectHistoryPage, QueueDirectAttachment, QueueDirectText, RetryDirectMessage } from '../../../wailsjs/go/main/App';
import { ChatHistory } from './ChatHistory';
import { ChatInput } from './ChatInput';
import { ChatMessageDialogs } from './ChatMessageDialogs';
import { ChatFile } from '../molecules/ChatFile';
import { attachmentLimitMessage, fitsChatAttachmentLimit, isChatImage, readChatAttachment } from './chatAttachments';
import { getPresence, PeerAvatar } from './FriendsView';
import { linksInText } from './chatLinks';

const searchPath = 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-2 5 6 6';
const actions = [
  ['Llamada de voz', 'M4 3h4l2 5-3 2a15 15 0 0 0 7 7l2-3 5 2v4c-9 2-19-8-17-17Z'],
  ['Videollamada', 'M3 6h12v12H3zM15 10l6-4v12l-6-4'],
];
const presenceLabels = { online: 'En línea', offline: 'Desconectado', away: 'Ausente' };

function DirectIcon({ path }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d={path} /></svg>;
}

export function DirectMessagesSidebar({ peers, peer, onSelect, onNew, unread }) {
  const total = Object.values(unread).reduce((sum, count) => sum + count, 0);
  return (
    <section className="direct-sidebar" aria-labelledby="direct-heading">
      <div className="direct-sidebar__heading">
        <h2 id="direct-heading" className="workspace-title">Mensajes directos</h2>
        {total > 0 && <span className="direct-unread" aria-label={`${total} mensajes sin leer`}>{total}</span>}
        <button className="direct-sidebar__add" type="button" onClick={onNew} aria-label="Elegir contacto para un mensaje directo" title="Nuevo mensaje directo"><DirectIcon path="M12 5v14M5 12h14" /></button>
      </div>
      <ul>
        {peers.map((contact) => (
          <li key={contact.code}>
            <button className="direct-peer" type="button" aria-pressed={peer?.code === contact.code} onClick={() => onSelect(contact.code)}>
              <PeerAvatar user={contact} />
              <span className="direct-peer__text"><strong>{contact.name}</strong><small>{contact.code}</small></span>
              {unread[contact.code] > 0 && (
                <span className="direct-unread" aria-label={`${unread[contact.code]} mensajes sin leer`}>{unread[contact.code]}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {!peers.length && <p className="workspace-hint">Todavía no hay contactos para mostrar.</p>}
    </section>
  );
}

export function DirectMessageHeader({ peer, searchOpen, searchQuery, onSearchQuery, onToggleSearch }) {
  return (
    <>
      <div className="direct-header">
        {peer && <PeerAvatar user={peer} />}
        <div>
          <div className="direct-header__title">
            <h1>{peer?.name || 'Mensajes directos'}</h1>
            {peer && <span>{presenceLabels[getPresence(peer)]}</span>}
          </div>
          <p>Mensaje directo{peer?.code ? ` · ${peer.code}` : ''}</p>
        </div>
      </div>
      <div className="direct-header__actions">
        {actions.map(([label, path]) => (
          <Button key={label} size="sm" variant="secondary" aria-label={label} title={label} disabled><DirectIcon path={path} /></Button>
        ))}
        <div className="direct-header-search" data-open={searchOpen}>
          {searchOpen ? <>
          <DirectIcon path={searchPath} />
          <Input type="search" autoFocus placeholder="Buscar mensajes" aria-label="Buscar mensajes en esta conversación"
            value={searchQuery} onChange={(event) => onSearchQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Escape') onToggleSearch(); }} />
          <Button className="direct-header-search__close" size="sm" variant="ghost" aria-label="Cerrar búsqueda" onClick={onToggleSearch}>
            <DirectIcon path="M6 6l12 12M18 6 6 18" />
          </Button>
          </> : <Button size="sm" variant="secondary" aria-label="Buscar en el chat" title="Buscar en el chat"
            aria-expanded={false} disabled={!peer} onClick={onToggleSearch}><DirectIcon path={searchPath} /></Button>}
        </div>
      </div>
    </>
  );
}

export function useDirectMessages(code, searchOpen = false) {
  const [history, setHistory] = useState({ code: null, messages: [] });
  const [page, setPage] = useState({ code: null, limit: 100 });
  const [sharedMessages, setSharedMessages] = useState([]);
  const [unread, setUnread] = useState({});
  const [error, setError] = useState('');
  const limit = page.code === code ? page.limit : 100;
  const loadOlder = () => setPage({ code, limit: Math.min(limit + 100, 100000) });

  useEffect(() => {
    let mounted = true;
    let revision = 0;
    const refresh = async () => {
      const current = ++revision;
      try {
        const [messages, shared] = code ? await Promise.all([
          searchOpen || limit >= 100000 ? OpenDirectHistory(code) : OpenDirectHistoryPage(code, limit),
          OpenDirectHistory(code),
        ]) : [[], []];
        const counts = await GetDirectUnread();
        if (mounted && current === revision) {
          setHistory({ code, messages: (messages ?? []).filter((message) => message.peer === code) });
          setSharedMessages((shared ?? []).filter((message) => message.peer === code));
          setUnread(counts ?? {});
          setError('');
        }
      } catch (failure) {
        if (mounted && current === revision) setError(String(failure));
      }
    };
    const off = EventsOn('direct_messages_changed', refresh);
    refresh();
    return () => {
      mounted = false;
      off();
    };
  }, [code, limit, searchOpen]);

  const messages = code && history.code === code ? history.messages : [];
  return { messages, sharedMessages: history.code === code ? sharedMessages : [], unread, error,
    loadOlder: !searchOpen && messages.length >= limit && limit < 100000 ? loadOlder : undefined };
}

function searchWords(value) {
  return (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

export function DirectMessageWorkspace({ peer, messages, historyError, requests = [], requestError, onRequestAction, searchOpen, searchQuery = '', onSearchQuery, onLoadOlder }) {
  const [attachments, setAttachments] = useState([]);
  const [sendError, setSendError] = useState('');
  const [image, setImage] = useState(null);
  const [highlight, setHighlight] = useState(null);
  const markVisible = useCallback((ids) => {
    if (peer?.code) MarkDirectRead(peer.code, ids).catch((error) => setSendError(String(error)));
  }, [peer?.code]);
  const retry = (id) => {
    if (peer?.code) RetryDirectMessage(peer.code, id).catch((error) => setSendError(String(error)));
  };
  useEffect(() => {
    if (!searchOpen || searchQuery.trim()) setHighlight(null);
  }, [searchOpen, searchQuery]);
  useEffect(() => {
    if (highlight == null) return;
    const timeout = setTimeout(() => setHighlight(null), 2200);
    return () => clearTimeout(timeout);
  }, [highlight]);
  const words = searchOpen ? searchWords(searchQuery) : [];
  const results = words.length ? messages.flatMap((message, index) => {
    const fields = searchWords([message.text, message.file?.name, message.image ? 'Imagen compartida' : ''].filter(Boolean).join(' '));
    return words.every((word) => fields.some((field) => field.includes(word))) ? [{ message, index }] : [];
  }).reverse() : [];
  const addAttachments = (files) => {
    const incoming = files.filter(fitsChatAttachmentLimit).map((file) => ({ id: crypto.randomUUID(), file }));
    setAttachments((current) => [...current, ...incoming]);
    setSendError(incoming.length === files.length ? '' : attachmentLimitMessage);
  };
  const send = async (action) => {
    setSendError('');
    try {
      await action();
      return true;
    } catch (error) {
      setSendError(String(error));
      return false;
    }
  };

  return (
    <main className="main-layout__chat direct-workspace" aria-label="Conversación directa"
      onDragOver={(event) => {
        if (peer && event.dataTransfer.types.includes('Files')) event.preventDefault();
      }}
      onDrop={(event) => {
        if (!peer || !event.dataTransfer.files.length) return;
        event.preventDefault();
        addAttachments(Array.from(event.dataTransfer.files));
      }}
      onPaste={(event) => {
        const clipboard = event.clipboardData;
        const files = clipboard.files.length ? Array.from(clipboard.files) :
          Array.from(clipboard.items).filter(({ kind }) => kind === 'file').map((item) => item.getAsFile()).filter(Boolean);
        if (!peer || !files.length) return;
        if (!clipboard.getData('text/plain')) event.preventDefault();
        addAttachments(files);
      }}>
      {(requests.length > 0 || requestError) && <section className="direct-requests" aria-label="Solicitudes de amistad">
        <h2 className="workspace-label">Solicitudes de amistad</h2>
        {requestError && <p role="alert">{requestError}</p>}
        {requests.map((contact) => <div className="direct-request" key={contact.code}>
          <span>{contact.name} · {contact.code}</span>
          <Button size="sm" variant="success" onClick={() => onRequestAction(contact, 'accept')}>Aceptar</Button>
          <Button size="sm" onClick={() => onRequestAction(contact, 'reject')}>Rechazar</Button>
          <Button size="sm" variant="danger" onClick={() => onRequestAction(contact, 'block')}>Bloquear</Button>
        </div>)}
      </section>}
      {words.length ? <section className="direct-search-results" aria-label="Resultados de búsqueda">
        <p role="status">{results.length} resultados</p>
        {results.map(({ message, index }) => <button type="button" key={message.id ?? index} onClick={() => {
          onSearchQuery('');
          setHighlight(index);
        }}><strong>{message.sender}</strong><span>{message.text || message.file?.name || 'Imagen compartida'}</span><small>Ir al mensaje</small></button>)}
      </section> : messages.length ? <ChatHistory messages={messages} avatars={{ [peer?.name]: peer?.avatar }} highlightedIndex={highlight} onOpenImage={setImage} direct onVisible={markVisible} onRetry={retry} onLoadOlder={onLoadOlder} /> : (
        <div className="direct-workspace__empty">
          <p>{peer ? 'No hay mensajes directos.' : 'Selecciona un contacto para ver la conversación.'}</p>
        </div>
      )}
      <ChatInput key={peer?.code ?? 'no-contact'} disabled={!peer} placeholder={peer ? `Escribe un mensaje a ${peer.name}…` : 'Escribe un mensaje…'}
        attachments={attachments} attachmentError={sendError || historyError} onAddAttachments={addAttachments}
        onRemoveAttachment={(id) => setAttachments((current) => current.filter((item) => item.id !== id))}
        onSend={(text) => send(() => QueueDirectText(peer.code, text))}
        onSendAttachment={(file) => send(async () => QueueDirectAttachment(peer.code, file.name, await readChatAttachment(file), isChatImage(file)))} />
      {image && <ChatMessageDialogs selection={{ action: 'image', message: image }} onClose={() => setImage(null)} />}
    </main>
  );
}

function collectSharedLinks(messages) {
  const links = new Set();
  for (const { text, kind } of messages) {
    if (kind && kind !== 'text') continue;
    for (const url of linksInText(text)) links.add(url.href);
  }
  return [...links];
}

export function DirectSharedItems({ messages = [] }) {
  const links = collectSharedLinks(messages);
  const images = messages.filter(({ image }) => image);
  const files = messages.filter(({ file }) => file);
  const [image, setImage] = useState(null);
  return (
    <aside className="main-layout__context direct-shared" aria-label="Contenido compartido en la conversación">
      <section className="channel-section">
        <h2 className="channel-section__heading">Imágenes compartidas <span>{images.length}</span></h2>
        {images.length ? <div className="direct-shared__images">{images.map((message) => (
          <button key={message.id} className="chat-message__image-button" type="button" aria-label="Ampliar imagen" onClick={() => setImage(message)}>
            <img src={message.image} alt="" />
          </button>
        ))}</div> : <p>Sin imágenes compartidas.</p>}
      </section>
      <section className="channel-section">
        <h2 className="channel-section__heading">Archivos compartidos <span>{files.length}</span></h2>
        {files.length ? files.map(({ id, file }) => <ChatFile key={id} file={file} />) : <p>Sin archivos compartidos aún.</p>}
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
      {image && <ChatMessageDialogs selection={{ action: 'image', message: image }} onClose={() => setImage(null)} />}
    </aside>
  );
}

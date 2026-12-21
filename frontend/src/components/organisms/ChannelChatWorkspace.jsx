import { useEffect, useMemo, useRef, useState } from 'react';
import { BrowserOpenURL, ClipboardSetText } from '../../../wailsjs/runtime/runtime';
import { Button, Input } from '../atoms';
import { AnchoredPopover } from '../atoms/AnchoredPopover';
import { ChatHistory } from './ChatHistory';
import { linksInText } from './chatLinks';
import { ChatFile } from '../molecules/ChatFile';
import { attachmentLimitMessage, fitsChatAttachmentLimit } from './chatAttachments';
import { ChatMessageDialogs } from './ChatMessageDialogs';

const icons = {
  search: 'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0Zm-2 5 6 6',
  history: 'M4 5v5h5M4 10a8 8 0 1 1 1 8m7-11v5l3 2',
  close: 'm6 6 12 12M18 6 6 18',
  files: 'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6',
  images: 'M3 4h18v16H3zM3 16l5-5 4 4 4-6 5 6M8 8h.01',
  links: 'm10 14 4-4m-5 6-2 2a4 4 0 0 1-6-6l4-4m10 0 2-2a4 4 0 0 1 6 6l-4 4',
};
const categories = { files: 'Archivos', images: 'Imágenes', links: 'Enlaces' };

function ChatIcon({ name }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>;
}

export function TextRoomIcon({ room }) {
  const icon = room.access === 'Oculto' ? '◌' : room.access !== 'Público' ? '🔒' : '#';
  return <span aria-hidden="true">{icon}</span>;
}

export function ChannelChatWorkspace({ room, messages, avatars, rolesByName, onSendAttachment, onChangeMessage, onCloseChat, children }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(null);
  const [highlight, setHighlight] = useState(null);
  const [expandedImage, setExpandedImage] = useState(null);
  const [copied, setCopied] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [attachmentError, setAttachmentError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [messageMenu, setMessageMenu] = useState(null);
  const [messageDialog, setMessageDialog] = useState(null);
  const dragDepth = useRef(0);
  const nextAttachment = useRef(0);
  const position = useRef({ top: 0, atEnd: true });
  const term = query.trim().toLocaleLowerCase();
  const mode = category ?? (term ? 'search' : 'conversation');
  const indexed = useMemo(() => messages.map((message, index) => ({
    ...message, index, links: linksInText(message.text), imageName: message.image ? 'Imagen compartida' : '',
  })).reverse(), [messages]);
  const matches = (...fields) => fields.some((value) => value?.toLocaleLowerCase().includes(term));
  const results = mode === 'search'
    ? indexed.filter((message) => matches(message.sender, message.text, message.imageName, message.file?.name, ...message.links.map(({ href }) => href)))
    : mode === 'images'
      ? indexed.filter((message) => message.image && matches(message.sender, message.imageName))
      : mode === 'links'
        ? indexed.flatMap((message) => message.links.filter((link) => matches(link.href, link.hostname, message.sender)).map((link) => ({ ...message, link })))
        : mode === 'files'
          ? indexed.filter((message) => message.file && matches(message.sender, message.file.name))
          : [];

  const addAttachments = (files) => {
    if (!files.length || !onSendAttachment) return;
    const accepted = files.filter(fitsChatAttachmentLimit);
    setAttachmentError(accepted.length === files.length ? '' : attachmentLimitMessage);
    const items = accepted.map((file) => ({ id: nextAttachment.current++, file }));
    setAttachments((current) => [...current, ...items]);
  };

  const hasFiles = (event) => event.dataTransfer.types.includes('Files');

  const pasteAttachments = async (event) => {
    if (!onSendAttachment) return;
    const clipboard = event.clipboardData;
    const files = Array.from(clipboard.files);
    if (!files.length) {
      for (const item of clipboard.items) {
        if (item.kind !== 'file') continue;
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
    if (files.length) {
      if (!clipboard.getData('text/plain')) event.preventDefault();
      addAttachments(files);
      return;
    }
    if (clipboard.types.includes('text/plain') || !navigator.clipboard?.read) return;
    try {
      const items = await navigator.clipboard.read();
      const images = [];
      for (const item of items) {
        const type = item.types.find((value) => /^image\/(png|jpeg|gif|webp)$/.test(value));
        if (!type) continue;
        const blob = await item.getType(type);
        images.push(new File([blob], `captura.${type.split('/')[1]}`, { type }));
      }
      addAttachments(images);
    } catch {
      setAttachmentError('No se pudo leer la captura del portapapeles. Puedes adjuntarla con el clip.');
    }
  };

  useEffect(() => {
    if (highlight == null) return;
    const timeout = setTimeout(() => setHighlight(null), 2200);
    return () => clearTimeout(timeout);
  }, [highlight]);

  const showConversation = () => {
    setQuery('');
    setCategory(null);
    setExpandedImage(null);
  };

  const locate = (index) => {
    showConversation();
    setHighlight(index);
  };

  const openMessageMenu = (event, message) => {
    event.preventDefault();
    const anchor = event.currentTarget.getBoundingClientRect();
    setMessageMenu({
      message,
      x: Math.max(4, Math.min(event.clientX || anchor.left, window.innerWidth - 170)),
      y: Math.max(4, Math.min(event.clientY || anchor.bottom, window.innerHeight - 92)),
    });
  };

  const selectMessageAction = (action) => {
    setMessageDialog({ action, message: messageMenu.message });
    setMessageMenu(null);
  };

  return (
    <>
      <div className="main-layout__chat-heading channel-chat-heading">
        <h2 className="main-layout__chat-title" title={room.name}><TextRoomIcon room={room} />{room.name}</h2>
        <div className="channel-chat-search">
          <ChatIcon name="search" />
          <Input type="text" aria-label="Buscar mensajes" placeholder="Buscar mensajes" value={query} onChange={(event) => {
            setQuery(event.target.value);
            setExpandedImage(null);
          }} />
          {query && <Button size="sm" variant="ghost" aria-label="Limpiar búsqueda" onClick={() => setQuery('')}>×</Button>}
        </div>
        <AnchoredPopover label="Historial" className="channel-chat-menu" triggerClassName="channel-chat-menu-trigger"
          trigger={<><ChatIcon name="history" /><span>Historial</span><span aria-hidden="true">⌄</span></>}>
          {(close) => Object.entries(categories).map(([id, label]) => (
            <Button key={id} variant="ghost" size="sm" onClick={() => {
              setCategory(id);
              setQuery('');
              setExpandedImage(null);
              close();
            }}><ChatIcon name={id} />{label}</Button>
          ))}
        </AnchoredPopover>
        <Button className="context-icon-button" variant="ghost" size="sm" aria-label="Cerrar chat"
          title="Cerrar chat" onClick={onCloseChat}><ChatIcon name="close" /></Button>
      </div>
      <div className="channel-chat-drop-area" data-dragging={dragging}
        onDragEnter={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          dragDepth.current += 1;
          if (onSendAttachment) setDragging(true);
        }}
        onDragOver={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = onSendAttachment ? 'copy' : 'none';
        }}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (!dragDepth.current) setDragging(false);
        }}
        onDrop={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          addAttachments(Array.from(event.dataTransfer.files));
        }}
        onPaste={pasteAttachments}>
      {mode === 'conversation' ? (
        <ChatHistory messages={messages} avatars={avatars} rolesByName={rolesByName} readingPosition={position}
          highlightedIndex={highlight} onMessageMenu={openMessageMenu}
          onOpenImage={(message) => setMessageDialog({ action: 'image', message })} />
      ) : (
        <section className="chat-history channel-chat-results" aria-label={categories[mode] ?? 'Resultados de búsqueda'}>
          <div className="channel-chat-results__heading">
            <strong>{categories[mode] ?? 'Resultados de búsqueda'}</strong>
            <Button size="sm" variant="ghost" onClick={showConversation}>Volver al chat</Button>
          </div>
          {expandedImage ? (
            <div className="channel-chat-image-expanded">
              <Button size="sm" variant="ghost" onClick={() => setExpandedImage(null)}>Volver a imágenes</Button>
              <img src={expandedImage.image} alt={expandedImage.imageName} />
              <small>{expandedImage.sender}{expandedImage.time && ` · ${expandedImage.time}`}</small>
              <Button size="sm" variant="ghost" onClick={() => setMessageDialog({ action: 'image', message: expandedImage })}>Ampliar o descargar</Button>
              <Button size="sm" variant="ghost" onClick={() => locate(expandedImage.index)}>Ir al mensaje</Button>
            </div>
          ) : results.length ? (
            <div className={`channel-chat-results__items channel-chat-results__items--${mode}`}>
              {results.map((item) => (
                <article key={item.link ? `${item.index}:${item.link.href}` : item.index} className="channel-chat-result">
                  {item.image && <button className="channel-chat-result__image" aria-label="Ampliar imagen" type="button" onClick={() => {
                    setQuery('');
                    setCategory('images');
                    setExpandedImage(item);
                  }}><img src={item.image} alt={item.imageName} /></button>}
                  <small>{item.sender}{item.time && ` · ${item.time}`}</small>
                  {item.link ? (
                    <>
                      <strong>{item.link.hostname}</strong>
                      <a href={item.link.href} onClick={(event) => { event.preventDefault(); BrowserOpenURL(item.link.href); }}>{item.link.href}</a>
                    </>
                  ) : item.file ? <ChatFile file={item.file} /> : item.text && <p>{item.text}</p>}
                  <div className="channel-chat-result__actions">
                    <Button size="sm" variant="ghost" onClick={() => locate(item.index)}>Ir al mensaje</Button>
                    {item.text && <Button size="sm" variant="ghost" onClick={async () => {
                      const ok = await ClipboardSetText(item.text).catch(() => false);
                      setCopied(ok ? item.index : null);
                    }}>{copied === item.index ? 'Copiado' : 'Copiar mensaje'}</Button>}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="channel-chat-results__empty">{term ? 'No hay resultados para esta búsqueda.' : `Todavía no hay ${categories[mode].toLocaleLowerCase()} compartidos en este chat.`}</p>
          )}
        </section>
      )}
      {children({
        attachments,
        attachmentError,
        onAddAttachments: onSendAttachment && addAttachments,
        onSendAttachment,
        onRemoveAttachment: (id) => setAttachments((current) => current.filter((item) => item.id !== id)),
      })}
      </div>
      {messageMenu && <div className="chat-message-menu-scrim" onContextMenu={(event) => {
        event.preventDefault();
        setMessageMenu(null);
      }} onClick={() => setMessageMenu(null)}>
        <div className="chat-message-menu" aria-label="Acciones del mensaje" role="group"
          style={{ left: messageMenu.x, top: messageMenu.y }} onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => { if (event.key === 'Escape') setMessageMenu(null); }}>
          {!messageMenu.message.image && !messageMenu.message.file &&
            <Button size="sm" variant="ghost" autoFocus onClick={() => selectMessageAction('edit')}>Editar mensaje</Button>}
          <Button size="sm" variant="ghost" autoFocus={Boolean(messageMenu.message.image || messageMenu.message.file)}
            onClick={() => selectMessageAction('delete')}>Eliminar mensaje</Button>
        </div>
      </div>}
      {messageDialog && <ChatMessageDialogs selection={messageDialog} onClose={() => setMessageDialog(null)}
        onChangeMessage={onChangeMessage} />}
    </>
  );
}

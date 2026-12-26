import { BrowserOpenURL } from '../../../wailsjs/runtime/runtime';
import { linkOccurrences } from '../organisms/chatLinks';
import { ChatFile } from './ChatFile';

function LinkedText({ text = '' }) {
  const parts = [];
  let offset = 0;
  for (const { address, index, url } of linkOccurrences(text)) {
    parts.push(text.slice(offset, index));
    parts.push(<a key={index} href={url.href} onClick={(event) => {
      event.preventDefault();
      BrowserOpenURL(url.href);
    }}>{address}</a>);
    offset = index + address.length;
  }
  return <>{parts}{text?.slice(offset)}</>;
}

const clock = new Intl.DateTimeFormat('es-CL', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function messageTime(value) {
  if (!value) return null;
  const date = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)
    ? value.replace(' ', 'T') + 'Z'
    : value);
  return Number.isNaN(date.getTime()) ? null : { iso: date.toISOString(), label: clock.format(date) };
}

function hueFrom(name = '') {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function ChatMessage({ sender, avatar, role, messages, startIndex = 0, highlightedIndex, onOpenImage, onMessageMenu, direct, onRetry }) {
  const name = sender || '?';
  const firstTime = messageTime(messages[0]?.time);
  return (
    <div className="chat-message" style={{ '--hue': hueFrom(name) }}>
      {avatar ? (
        <img className="chat-message__avatar chat-message__avatar--img" src={avatar} alt="" />
      ) : (
        <span className="chat-message__avatar" aria-hidden="true">
          {name.charAt(0).toUpperCase()}
        </span>
      )}
      <div className="chat-message__body">
        <div className="chat-message__header">
          <strong className="chat-message__sender">{name}</strong>
          {role?.name && <small className="chat-message__role" style={{ color: role.color }}>{role.name}</small>}
          {!direct && firstTime && <time className="chat-message__time" dateTime={firstTime.iso}>{firstTime.label}</time>}
        </div>
        <div className="chat-message__entries">
          {messages.map((message, index) => {
            const { id, text, image, file, time, own, edited } = message;
            const sent = direct || index > 0 ? messageTime(time) : null;
            const previous = index > 0 ? messageTime(messages[index - 1].time) : null;
            return (
              <div key={id ?? index} data-message-index={startIndex + index} className="chat-message__entry"
                data-read-id={direct && !own && !message.seen ? id : undefined}
                tabIndex={own && id && onMessageMenu ? 0 : undefined}
                onContextMenu={own && id && onMessageMenu ? (event) => onMessageMenu(event, message) : undefined}
                onKeyDown={own && id && onMessageMenu ? (event) => {
                  if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) onMessageMenu(event, message);
                } : undefined}
                data-highlighted={highlightedIndex === startIndex + index}>
                {image ? <button className="chat-message__image-button" type="button" onClick={() => onOpenImage(message)}
                  aria-label={`Ampliar imagen enviada por ${name}`}><img className="chat-message__image" src={image} alt="" /></button>
                  : file ? <ChatFile file={file} /> : <div className="chat-message__text"><LinkedText text={text} /></div>}
                {edited && <small className="chat-message__time">Editado</small>}
                {sent && (direct || sent.iso.slice(0, 16) !== previous?.iso.slice(0, 16)) && <span className="direct-message-meta">
                  <time className="chat-message__time" dateTime={sent.iso}>{sent.label}</time>
                  {direct && own && (message.failed ? <button className="direct-message-retry" type="button" title="Reintentar envío" aria-label="Reintentar envío" onClick={() => onRetry?.(id)}>!</button>
                    : <span className="direct-message-state" data-state={message.read ? 'read' : message.delivered ? 'delivered' : 'pending'}
                      role="img" aria-label={message.read ? 'Leído' : message.delivered ? 'Recibido' : 'Pendiente'} title={message.read ? 'Leído' : message.delivered ? 'Recibido' : 'Pendiente'}>
                      {message.delivered ? '★' : '◷'}</span>)}
                </span>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

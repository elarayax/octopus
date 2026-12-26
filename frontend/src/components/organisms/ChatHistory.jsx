import { useEffect, useLayoutEffect, useRef } from 'react';
import { ChatMessage } from '../molecules';

export function ChatHistory({ messages, avatars = {}, rolesByName, readingPosition, highlightedIndex, onOpenImage, onMessageMenu, direct, onVisible, onRetry, onLoadOlder }) {
  const feed = useRef(null);
  const prepend = useRef(null);
  const fallback = useRef({ top: 0, atEnd: true });
  const position = readingPosition ?? fallback;

  useEffect(() => {
    if (!direct || !onVisible || !feed.current) return;
    const element = feed.current;
    const observe = () => {
      observer.disconnect();
      if (document.visibilityState === 'visible' && document.hasFocus()) {
        element.querySelectorAll('[data-read-id]').forEach((node) => observer.observe(node));
      }
    };
    const observer = new IntersectionObserver((entries) => {
      if (document.visibilityState !== 'visible' || !document.hasFocus()) return;
      const ids = entries.filter((entry) => entry.isIntersecting).map((entry) => Number(entry.target.dataset.readId));
      if (ids.length) onVisible(ids);
    }, { root: element });
    observe();
    window.addEventListener('focus', observe);
    document.addEventListener('visibilitychange', observe);
    return () => { observer.disconnect(); window.removeEventListener('focus', observe); document.removeEventListener('visibilitychange', observe); };
  }, [direct, messages, onVisible]);

  useLayoutEffect(() => {
    const element = feed.current;
    if (prepend.current) {
      element.scrollTop = prepend.current.top + element.scrollHeight - prepend.current.height;
      position.current = { top: element.scrollTop, atEnd: false };
      prepend.current = null;
      return;
    }
    element.scrollTop = position.current.atEnd ? element.scrollHeight : position.current.top;
  }, [messages, position]);

  useLayoutEffect(() => {
    if (highlightedIndex == null) return;
    const element = feed.current;
    const target = element.querySelector(`[data-message-index="${highlightedIndex}"]`);
    if (!target) return;
    element.scrollTop += target.getBoundingClientRect().top - element.getBoundingClientRect().top - element.clientHeight / 3;
  }, [highlightedIndex]);

  const groups = [];
  messages.forEach((message, index) => {
    const previous = groups.at(-1);
    if (previous && previous.sender === message.sender) {
      previous.messages.push(message);
    } else {
      groups.push({ sender: message.sender, messages: [message], key: message.id ?? index, startIndex: index });
    }
  });

  return (
    <div ref={feed} className="chat-history" tabIndex={0} onScroll={(event) => {
      const element = event.currentTarget;
      position.current = { top: element.scrollTop, atEnd: element.scrollHeight - element.clientHeight - element.scrollTop < 24 };
    }}>
      {onLoadOlder && <button type="button" className="direct-load-older" onClick={() => {
        prepend.current = { top: feed.current.scrollTop, height: feed.current.scrollHeight };
        onLoadOlder();
      }}>Cargar mensajes anteriores</button>}
      {groups.length === 0 ? <p className="chat-history__empty">Todavía no hay mensajes en este chat.</p> : groups.map(({ sender, messages: groupMessages, key, startIndex }) => (
          <ChatMessage
            key={key}
            sender={sender}
            avatar={avatars[sender]}
            role={rolesByName?.get(sender)}
            messages={groupMessages}
            startIndex={startIndex}
            highlightedIndex={highlightedIndex}
            onOpenImage={onOpenImage}
            onMessageMenu={onMessageMenu}
            direct={direct} onRetry={onRetry}
          />
      ))}
    </div>
  );
}

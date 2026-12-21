import { useLayoutEffect, useRef } from 'react';
import { ChatMessage } from '../molecules';

export function ChatHistory({ messages, avatars = {}, rolesByName, readingPosition, highlightedIndex, onOpenImage, onMessageMenu }) {
  const feed = useRef(null);
  const fallback = useRef({ top: 0, atEnd: true });
  const position = readingPosition ?? fallback;

  useLayoutEffect(() => {
    const element = feed.current;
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
          />
      ))}
    </div>
  );
}

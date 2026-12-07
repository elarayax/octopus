import { useEffect, useRef } from 'react';
import { ChatMessage } from '../molecules';

export function ChatHistory({ messages, avatars = {} }) {
  const endRef = useRef(null);

  // Autoscroll al último mensaje
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages]);

  const groups = [];
  messages.forEach((message, index) => {
    const previous = groups.at(-1);
    if (previous && previous.sender === message.sender) {
      previous.messages.push(message);
    } else {
      groups.push({ sender: message.sender, messages: [message], key: message.id ?? index });
    }
  });

  return (
    <div className="chat-history">
      {messages.length === 0 ? (
        <div className="chat-history__empty">
          No hay mensajes aún. ¡Inicia el servidor y conéctate con tus amigos!
        </div>
      ) : (
        groups.map(({ sender, messages: groupMessages, key }) => (
          <ChatMessage
            key={key}
            sender={sender}
            avatar={avatars[sender]}
            messages={groupMessages}
          />
        ))
      )}
      <div ref={endRef} />
    </div>
  );
}

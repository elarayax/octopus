import { useState } from 'react';
import { Button, Input } from '../atoms';

export function ChatInput({ onSend, onSendImage, disabled = false, placeholder = 'Escribe un mensaje en #chat…' }) {
  const [text, setText] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (disabled || !text.trim()) return;
    const current = text;
    setText('');
    await onSend(current);
  };

  return (
    <form className="chat-input" onSubmit={submit}>
      <Button
        variant="ghost"
        size="sm"
        className="chat-input__attach"
        onClick={onSendImage}
        disabled={disabled}
        aria-label="Adjuntar imagen"
        title="Enviar imagen (PNG, JPG, GIF, WebP)"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M8 12v-5a4 4 0 0 1 8 0v10a5 5 0 0 1-10 0V8m4 0v9a1.5 1.5 0 0 0 3 0V7" />
        </svg>
      </Button>
      <Input
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label={placeholder}
        placeholder={placeholder}
        disabled={disabled}
      />
      <Button type="submit" variant="secondary" size="sm" className="chat-input__send" disabled={disabled}>Enviar</Button>
    </form>
  );
}

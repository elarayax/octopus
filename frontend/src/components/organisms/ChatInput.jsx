import { useRef, useState } from 'react';
import { Button, Input } from '../atoms';

export function ChatInput({
  onSend, attachments = [], attachmentError, onAddAttachments, onSendAttachment, onRemoveAttachment,
  disabled = false, textDisabled = false, placeholder = 'Escribe un mensaje en #chat…',
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const picker = useRef(null);

  const submit = async (event) => {
    event.preventDefault();
    const canSendText = !textDisabled && Boolean(text.trim());
    if (disabled || sending || (!canSendText && !attachments.length)) return;
    setSending(true);
    try {
      for (const { id, file } of attachments) {
        if (!await onSendAttachment(file)) return;
        onRemoveAttachment(id);
      }
      if (canSendText && await onSend(text) !== false) setText('');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {(attachments.length > 0 || attachmentError) && <div className="chat-attachment-tray">
        {attachments.map(({ id, file }) => (
          <span className="chat-attachment-chip" key={id}>
            <span title={file.name}>{file.name}</span>
            <Button variant="ghost" size="sm" onClick={() => onRemoveAttachment(id)} disabled={sending}
              aria-label={`Quitar ${file.name}`}>×</Button>
          </span>
        ))}
        {attachmentError && <small role="alert">{attachmentError}</small>}
      </div>}
      <form className="chat-input" onSubmit={submit}>
      {onAddAttachments && <input ref={picker} type="file" multiple hidden onChange={(event) => {
        onAddAttachments(Array.from(event.target.files));
        event.target.value = '';
      }} />}
      <Button
        variant="ghost"
        size="sm"
        className="chat-input__attach"
        onClick={() => picker.current?.click()}
        disabled={disabled || sending || !onAddAttachments}
        aria-label="Adjuntar archivos"
        title="Adjuntar archivos"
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
        readOnly={sending || textDisabled}
      />
      <Button type="submit" variant="secondary" size="sm" className="chat-input__send" disabled={disabled || sending || (textDisabled && !attachments.length)}>
        {sending ? 'Enviando…' : 'Enviar'}
      </Button>
      </form>
    </>
  );
}

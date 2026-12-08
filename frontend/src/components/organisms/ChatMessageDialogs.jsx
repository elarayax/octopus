import { useEffect, useRef, useState } from 'react';
import { SaveChatAttachment } from '../../../wailsjs/go/main/App';
import { Button } from '../atoms';

export function ChatMessageDialogs({ selection, onClose, onChangeMessage }) {
  const dialog = useRef(null);
  const [text, setText] = useState(selection.message.text ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { message, action } = selection;

  useEffect(() => {
    dialog.current.showModal();
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (action === 'image') {
        const data = message.image.split(',')[1];
        const warning = await SaveChatAttachment(JSON.stringify({ name: 'imagen.webp', data }));
        setError(warning);
      } else {
        await onChangeMessage(message.id, action, text);
        onClose();
      }
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  };

  const title = { image: 'Imagen compartida', edit: 'Editar mensaje', delete: '¿Eliminar este mensaje?' }[action];
  return (
    <dialog ref={dialog} className={`settings-modal chat-message-dialog chat-message-dialog--${action}`}
      aria-label={title} onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <form onSubmit={submit}>
        {action !== 'image' && <h3>{title}</h3>}
        {action === 'image' && <>
          <img src={message.image} alt={`Imagen enviada por ${message.sender}`} />
          <div className="chat-image-viewer__actions">
            <Button type="submit" variant="ghost" size="sm" disabled={busy} aria-label="Descargar imagen" title="Descargar imagen">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4" /></svg>
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={onClose} aria-label="Cerrar imagen" title="Cerrar imagen">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
            </Button>
          </div>
        </>}
        {action === 'edit' && <textarea aria-label="Texto del mensaje" value={text} onChange={(event) => setText(event.target.value)} />}
        {action === 'delete' && <p>Se quitará de tu historial.</p>}
        {error && <p role="alert">{error}</p>}
        {action !== 'image' && <div className="chat-message-dialog__actions">
          <Button variant="ghost" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant={action === 'delete' ? 'danger' : 'secondary'}
            disabled={busy || (action === 'edit' && !text.trim())}>
            {action === 'edit' ? 'Guardar' : 'Eliminar'}
          </Button>
        </div>}
      </form>
    </dialog>
  );
}

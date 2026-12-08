import { useState } from 'react';
import { SaveChatAttachment } from '../../../wailsjs/go/main/App';

export function ChatFile({ file }) {
  const [error, setError] = useState('');
  const save = async () => {
    setError('');
    try {
      setError(await SaveChatAttachment(JSON.stringify(file)));
    } catch {
      setError('No se pudo guardar el archivo.');
    }
  };

  return (
    <div className="chat-file">
      <button type="button" onClick={save} title="Guardar archivo">↓ {file.name}</button>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}

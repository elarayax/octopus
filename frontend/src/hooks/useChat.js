import { useState, useEffect, useCallback, useRef } from 'react';
import { SendMessage, SendChatAttachment, GetChatHistory } from '../../wailsjs/go/main/App';
import { EventsOn } from '../../wailsjs/runtime/runtime';
import { isChatImage, readChatAttachment } from '../components/organisms/chatAttachments';

export function useChat({ notify, channel }) {
  const [history, setHistory] = useState(null);
  const request = useRef(0);

  const reload = useCallback(() => {
    if (!channel) return;
    const id = ++request.current;
    GetChatHistory()
      .then((messages) => {
        if (id === request.current) setHistory((current) => {
          const loaded = messages ?? [];
          const ids = new Set(loaded.map((message) => message.id).filter(Boolean));
          const arrived = current?.channel === channel
            ? current.messages.filter((message) => message.id && !ids.has(message.id)) : [];
          return { channel, messages: [...loaded, ...arrived] };
        });
      })
      .catch((err) => console.error('Error cargando historial de SQLite:', err));
  }, [channel]);

  useEffect(() => {
    if (!channel) return;
    reload();

    const offMsg = EventsOn('receive_message', (msg) => {
      if (msg.channelCode && msg.channelCode !== channel) return;
      const message = { ...msg, time: msg.time || new Date().toISOString().slice(0, 19).replace('T', ' ') };
      setHistory((current) => {
        if (current?.channel !== channel) return { channel, messages: [message] };
        if (message.id && current.messages.some((item) => item.id === message.id)) return current;
        return { channel, messages: [...current.messages, message] };
      });
    });
    // Al conectar con un peer se fusionan los historiales: recargar
    const offSync = EventsOn('history_synced', (_count, code) => {
      if (code && code !== channel) return;
      reload();
    });
    return () => {
      request.current += 1;
      offMsg();
      offSync();
    };
  }, [channel, reload]);

  const send = useCallback(
    async (text) => {
      if (!text.trim()) return;
      try {
        const res = await SendMessage(text);
        if (res === 'Enviado') return true;
        notify(res, 'error');
      } catch (err) {
        notify(`No se pudo enviar el mensaje: ${err}`, 'error');
      }
      return false;
    },
    [notify]
  );

  const sendAttachment = useCallback(async (file) => {
    try {
      const data = await readChatAttachment(file);
      const image = isChatImage(file);
      const res = await SendChatAttachment(channel, file.name, data, image);
      if (res === 'Enviado') return true;
      notify(res, 'error');
    } catch (err) {
      notify(`No se pudo enviar el archivo: ${err}`, 'error');
    }
    return false;
  }, [channel, notify]);

  return { messages: history?.channel === channel ? history.messages : [], send, sendAttachment, reload };
}

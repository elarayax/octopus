import { useState, useEffect, useCallback, useRef } from 'react';
import { SendMessage, SendImageFromDialog, GetChatHistory, GetCurrentChannelCode, ReactToMessage } from '../../wailsjs/go/main/App';
import { EventsOn } from '../../wailsjs/runtime/runtime';
import { nowUtc } from '../utils/time';

export function useChat({ notify, onIncoming }) {
  const [messages, setMessages] = useState([]);
  const [replyTo, setReplyTo] = useState(null);
  const channelRef = useRef(null);
  const requestRef = useRef(0);
  const onIncomingRef = useRef(onIncoming);
  useEffect(() => {
    onIncomingRef.current = onIncoming;
  });

  const reload = useCallback(() => {
    const request = ++requestRef.current;
    const channel = channelRef.current;
    GetChatHistory()
      .then((history) => {
        if (request !== requestRef.current || channel !== channelRef.current) return;
        const loaded = (history || []).filter((msg) => !msg.channelCode || msg.channelCode === channel);
        setMessages((current) => {
          const ids = new Set(loaded.map((msg) => msg.id).filter(Boolean));
          const arrived = current.filter((msg) => msg.channelCode === channel && msg.id && !ids.has(msg.id));
          return [...loaded, ...arrived];
        });
      })
      .catch((err) => console.error('Error cargando historial de SQLite:', err));
  }, []);

  useEffect(() => {
    const offMsg = EventsOn('receive_message', (msg) => {
      if (channelRef.current === null || (msg.channelCode && msg.channelCode !== channelRef.current)) return;
      // Los mensajes en vivo no traen hora: se marca la de llegada
      setMessages((prev) => prev.some((item) => msg.id && item.id === msg.id)
        ? prev : [...prev, msg.time ? msg : { ...msg, time: nowUtc() }]);
      onIncomingRef.current?.(msg);
    });
    // Al conectar con un peer se fusionan los historiales: recargar
    const offSync = EventsOn('history_synced', (_added, channel) => {
      if (!channel || channel === channelRef.current) reload();
    });
    const offReaction = EventsOn('reaction', (_id, _emoji, _user, _add, channel) => {
      if (!channel || channel === channelRef.current) reload();
    });
    // Al cambiar de canal: recargar mensajes del canal activo
    const offSwitch = EventsOn('channel_switched', (channel) => {
      if (channelRef.current !== channel) {
        channelRef.current = channel || '';
        setMessages([]);
        setReplyTo(null);
      }
      reload();
    });
    GetCurrentChannelCode().then((channel) => {
      if (channelRef.current !== null) return;
      channelRef.current = channel || '';
      reload();
    }).catch((err) => console.error('Error obteniendo el canal activo:', err));
    return () => {
      offMsg();
      offSync();
      offReaction();
      offSwitch();
    };
  }, [reload]);

  const send = useCallback(
    async (text, replyID) => {
      if (!text.trim()) return;
      try {
        const target = replyID || (typeof replyTo === 'string' ? replyTo : replyTo?.id) || '';
        const res = await SendMessage(text, target);
        if (res !== 'Enviado') notify(res, 'error');
        else setReplyTo(null);
      } catch (err) {
        notify(`No se pudo enviar el mensaje: ${err}`, 'error');
      }
    },
    [notify, replyTo]
  );

  const react = useCallback(async (id, emoji) => {
    try {
      const res = await ReactToMessage(id, emoji);
      if (res !== 'OK') notify(res, 'error');
      else reload();
    } catch (err) {
      notify(`No se pudo enviar la reacción: ${err}`, 'error');
    }
  }, [notify, reload]);

  const sendImage = useCallback(async () => {
    try {
      const res = await SendImageFromDialog();
      if (!res) return; // usuario canceló el diálogo
      if (res !== 'Enviado') notify(res, 'error');
    } catch (err) {
      notify(`No se pudo enviar la imagen: ${err}`, 'error');
    }
  }, [notify]);

  return { messages, send, sendImage, reload, replyTo, setReplyTo, react };
}

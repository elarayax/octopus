import { useState, useEffect, useCallback, useRef } from 'react';
import { GetUsername, SetUsername, GetAvatar, SetAvatarFromDialog } from '../../wailsjs/go/main/App';

export function useProfile({ notify }) {
  const [username, setUsername] = useState('');
  const [avatar, setAvatar] = useState('');
  const nameRevision = useRef(0);
  const avatarRevision = useRef(0);

  useEffect(() => {
    let mounted = true;
    const timers = new Set();
    const load = (request, apply, revision) => {
      const initialRevision = revision.current;
      let attempt = 0;
      const run = async () => {
        try {
          const value = await request();
          if (mounted && revision.current === initialRevision) apply(value || '');
        } catch (error) {
          if (!mounted) return;
          console.error('Error cargando el perfil:', error);
          const timer = setTimeout(() => { timers.delete(timer); void run(); }, Math.min(1000 * 2 ** attempt++, 10000));
          timers.add(timer);
        }
      };
      void run();
    };
    load(GetUsername, setUsername, nameRevision);
    load(GetAvatar, setAvatar, avatarRevision);
    return () => { mounted = false; timers.forEach(clearTimeout); };
  }, []);

  const save = useCallback(async (username) => {
    try {
      const name = await SetUsername(username);
      nameRevision.current += 1;
      setUsername(name);
      notify(`Nombre guardado: ${name}`, 'success');
      return true;
    } catch (err) {
      notify(`No se pudo guardar el nombre: ${err}`, 'error');
      return false;
    }
  }, [notify]);

  const pickAvatar = useCallback(async () => {
    try {
      const res = await SetAvatarFromDialog();
      if (!res) return; // usuario canceló el diálogo
      if (res.startsWith('Error:')) {
        notify(res, 'error');
        return;
      }
      avatarRevision.current += 1;
      setAvatar(res);
      notify('¡Foto de perfil actualizada!', 'success');
    } catch (err) {
      notify(`No se pudo cambiar la foto: ${err}`, 'error');
    }
  }, [notify]);

  return { username, save, avatar, pickAvatar };
}

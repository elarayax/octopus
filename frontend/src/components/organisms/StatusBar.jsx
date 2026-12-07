import { useState } from 'react';
import { Button, Input, StatusDot } from '../atoms';
import { AnchoredPopover } from '../atoms/AnchoredPopover';
import { StatItem } from '../molecules';
import { STATUS } from '../../hooks/useP2P';

const STATUS_VIEW = {
  [STATUS.IDLE]: { tone: 'idle', text: 'Servidor no iniciado' },
  [STATUS.LISTENING]: { tone: 'warning', text: 'Servidor activo, esperando conexiones...' },
  [STATUS.CONNECTING]: { tone: 'warning', text: 'Conectando con peer...' },
  [STATUS.ONLINE]: { tone: 'success', text: 'En línea - P2P WebRTC' },
};

export function StatusBar({ status, peers, server }) {
  const view = STATUS_VIEW[status] ?? STATUS_VIEW[STATUS.IDLE];
  const isStarted = status !== STATUS.IDLE;

  const [nombre, setNombre] = useState('');
  const [subtitulo, setSubtitulo] = useState('');
  const [icono, setIcono] = useState('');

  // Sincronizar con el canal activo cuando se abre el popover
  const resetIdentity = () => {
    setNombre(server.channel?.nombre ?? '');
    setSubtitulo(server.channel?.subtitulo ?? '');
    setIcono(server.channel?.icono ?? '');
  };

  const startAndClose = async () => {
    if (server?.onSaveChannel && (nombre.trim() || subtitulo.trim() || icono.trim())) {
      await server.onSaveChannel(nombre, subtitulo, icono);
    }
    if (server?.onStart) {
      server.onStart();
    }
  };

  const pickImageIcon = async () => {
    if (!server?.onSetChannelIcon) return;
    const res = await server.onSetChannelIcon();
    if (res && res.startsWith('data:image')) {
      setIcono(res);
    } else if (res && res !== 'Enviado') {
      console.error(res);
    }
  };

  return (
    <div className="status-bar">
      <StatItem label="Estado">
        <StatusDot tone={view.tone} /> <span>{view.text}</span>
      </StatItem>

      {server && (
        <div className="status-bar__server">
          {!isStarted && (
            <Button variant="success" size="sm" onClick={startAndClose}>
              ▶ Iniciar Servidor
            </Button>
          )}
          {isStarted && server.onManage && (
            <Button variant="secondary" size="sm" onClick={server.onManage}>⚙️ Editar</Button>
          )}
          {!isStarted && (
            <AnchoredPopover label={`Configurar servidor (puerto: ${server.port})`} trigger="⚙️" className="port-popover" onOpen={resetIdentity}>
              {(close) => (
              <form className="port-popover__form" onSubmit={(event) => { event.preventDefault(); close(); startAndClose(); }}>
                <div className="port-popover__row">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={pickImageIcon}
                    title="Usar imagen como ícono del canal"
                  >
                    🖼️
                  </Button>
                  {icono && icono.startsWith('data:image') && (
                    <img className="port-popover__icon-preview" src={icono} alt="" />
                  )}
                  {(!icono || !icono.startsWith('data:image')) && (
                    <Input
                      id="channel-icon"
                      aria-label="Emoji del canal"
                      className="port-popover__icon"
                      value={icono}
                      onChange={(e) => setIcono(e.target.value)}
                      placeholder="🐙"
                      maxLength={4}
                    />
                  )}
                  <label className="port-popover__label" htmlFor="port-input">
                    Puerto
                  </label>
                  <Input
                    id="port-input"
                    className="port-popover__port"
                    value={server.port}
                    onChange={(e) => server.onPortChange(e.target.value)}
                    placeholder="8080"
                  />
                </div>
                <div className="port-popover__row">
                  <Input
                    id="channel-name"
                    aria-label="Nombre del canal"
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    placeholder="Nombre del canal (ej: Lab de Redes)"
                  />
                </div>
                <div className="port-popover__row">
                  <Input
                    id="channel-subtitle"
                    aria-label="Subtítulo del canal"
                    value={subtitulo}
                    onChange={(e) => setSubtitulo(e.target.value)}
                    placeholder="Subtítulo (ej: chat del curso)"
                  />
                </div>
                <div className="port-popover__row port-popover__row--actions">
                  <Button variant="success" size="sm" type="submit">
                    ▶ Iniciar con esta identidad
                  </Button>
                </div>
              </form>
              )}
            </AnchoredPopover>
          )}
        </div>
      )}

      <StatItem label="Peers activos">
        <span className="status-bar__peers">{peers}</span>
      </StatItem>
    </div>
  );
}

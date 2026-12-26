import { useId, useState } from 'react';
import { Button } from '../atoms';

function ChannelIcon({ icono }) {
  if (icono && icono.startsWith('data:image')) {
    return <img className="channel-row__img" src={icono} alt="" />;
  }
  return <span className="channel-row__emoji">{icono || '🐙'}</span>;
}

export function ChannelsPanel({
  channels,
  ownCode,
  selectedCode,
  connectedCodes = [],
  connectingCodes = [],
  onSwitch,
  onConnect,
}) {
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [invite, setInvite] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const addFormId = useId();
  const code = invite.trim().toUpperCase();
  const term = query.trim().toLowerCase();
  const results = (channels ?? []).filter(({ nombre }) =>
    !term || nombre?.toLowerCase().includes(term)
  );

  return (
    <section className="panel channels-panel">
      <div className="channels-panel__heading">
        <h2 className="workspace-title">Canales</h2>
        <button
          type="button"
          className="channels-panel__add-toggle"
          aria-label="Agregar canal"
          title="Agregar canal"
          aria-expanded={adding}
          aria-controls={addFormId}
          onClick={() => setAdding((open) => !open)}
        >
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      </div>
      <form
        id={addFormId}
        className="channels-panel__add"
        hidden={!adding}
        onSubmit={(event) => {
          event.preventDefault();
          onConnect(code, accessCode.trim());
        }}
      >
        <label htmlFor={`${addFormId}-code`}>ID del canal</label>
        <input
          id={`${addFormId}-code`}
          className="input"
          placeholder="Ej. YDSCQT"
          autoComplete="off"
          spellCheck={false}
          value={invite}
          onChange={(event) => setInvite(event.target.value)}
        />
        <label htmlFor={`${addFormId}-invitation`}>Invitación (opcional)</label>
        <input id={`${addFormId}-invitation`} className="input" value={accessCode}
          onChange={(event) => setAccessCode(event.target.value)} autoComplete="off" />
        <Button type="submit" variant="info" size="sm" disabled={!/^[A-Z0-9]{6}$/.test(code) || connectingCodes.includes(code)}>
          Unirse
        </Button>
      </form>
      <div className="channels-panel__search">
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="5.5" />
          <path d="m15 15 4 4" />
        </svg>
        <input
          className="input"
          type="search"
          aria-label="Buscar canal"
          placeholder="Buscar canal"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {results.length === 0 && (
        <p className="channels-panel__empty">{term ? 'No hay coincidencias.' : 'Aún no hay canales guardados.'}</p>
      )}
      <ul className="channels-panel__list">
        {results.map((c) => {
          const isPersonal = c.codigo === ownCode;
          const isLocal = c.codigo === 'LOCAL';
          const isSelected = c.codigo === selectedCode;
          const isConnected = connectedCodes.includes(c.codigo);
          const isConnecting = connectingCodes.includes(c.codigo);
          const canConnect = !isPersonal && !isLocal && /^[A-Z0-9]{6}$/.test(c.codigo);
          const rowClasses = [
            'channel-row',
            isPersonal && 'channel-row--personal',
            isSelected && 'channel-row--selected',
            isConnecting && 'channel-row--connecting',
            isConnected && 'channel-row--connected',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <li key={c.codigo} className={rowClasses}>
              <button className="channel-row__main" onClick={() => onSwitch(c.codigo)} aria-pressed={isSelected} title="Cambiar a este canal">
                <ChannelIcon icono={c.icono} />
                <div className="channel-row__text">
                  <span className="channel-row__name">{c.nombre}</span>
                  {c.subtitulo && <span className="channel-row__sub">{c.subtitulo}</span>}
                  <span className="channel-row__code">{c.codigo}</span>
                </div>
              </button>
              {canConnect && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="channel-row__connect"
                  onClick={() => onConnect(c.codigo)}
                  disabled={isConnected || isConnecting}
                  title={isConnected ? `Conectado a ${c.codigo}` : isConnecting ? `Conectando a ${c.codigo}` : `Conectarse a ${c.codigo}`}
                >
                  {isConnected ? '✓' : isConnecting ? '…' : '▶'}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

import { useRef, useState } from 'react';
import { Button } from '../atoms';

const navigation = [
  { id: 'channels', label: 'Canales', icon: 'M3 4h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7l-4 4V4Zm16 5h2v12l-4-4H9' },
  { id: 'friends', label: 'Amigos', icon: 'M16 11a3 3 0 1 0 0-6M16 15c3 0 5 1.5 5 3v1h-4M12 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM3 19v-1c0-2 2.5-3 6-3s6 1 6 3v1H3Z' },
  { id: 'profile', label: 'Perfil', icon: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 20v-1c0-2.8 3.6-5 8-5s8 2.2 8 5v1H4Z' },
  { id: 'direct', label: 'Mensajes directos', icon: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm-1 2 9 6 9-6' },
  { id: 'mods', label: 'Mods', icon: 'M2 6h20v2a4 4 0 0 1-4 4h-2l-1 3 3 2v3H6v-3l3-2v-2C5 12 2 9 2 6Z' },
  { id: 'help', label: 'Ayuda', icon: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9.5 9a2.5 2.5 0 1 1 4.3 1.7c-1.1.9-1.8 1.3-1.8 2.8m0 3h.01' },
  { id: 'settings', label: 'Configuración', icon: 'm10 3-.6 2.5-1.8 1-2.5-.8-2 3.4L5 11v2l-1.9 1.9 2 3.4 2.5-.8 1.8 1L10 21h4l.6-2.5 1.8-1 2.5.8 2-3.4L19 13v-2l1.9-1.9-2-3.4-2.5.8-1.8-1L14 3h-4Zm5 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z' },
];

export function MainLayout({ layout, header, status, panels, chat, voiceActive, voiceDock, leaveChannel, onOpenProfile, onReloadMods, onOpenMods }) {
  const { sidebarPosition = 'left', panels: enabled = {} } = layout;
  const [section, setSection] = useState('channels');
  const [railExpanded, setRailExpanded] = useState(false);
  const [channelToLeave, setChannelToLeave] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const leaveDialog = useRef(null);
  const panel = (key) => enabled[key] !== false && panels[key];

  return (
    <div className={`main-layout main-layout--sidebar-${sidebarPosition}`} data-rail-expanded={railExpanded}>
      <nav className="main-layout__rail" aria-label="Navegación principal" data-expanded={railExpanded}>
        <div className="rail-brand">
          <button
            className="rail-brand__toggle"
            type="button"
            aria-label={railExpanded ? 'Contraer navegación de Octopus' : 'Expandir navegación de Octopus'}
            aria-expanded={railExpanded}
            onClick={() => setRailExpanded((expanded) => !expanded)}
          >
            <span className="main-layout__logo" aria-hidden="true">🐙</span>
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="m4 2 4 4-4 4" />
            </svg>
          </button>
          <span className="rail-brand__name" aria-hidden="true">Octopus</span>
        </div>
        {navigation.map(({ id, label, icon }) => (
          <button
            key={id}
            type="button"
            className={`rail-button rail-button--${id}`}
            aria-label={label}
            aria-pressed={id === 'profile' ? undefined : section === id}
            title={label}
            onClick={id === 'profile' ? onOpenProfile : () => setSection(id)}
          >
            <svg className="rail-button__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d={icon} />
            </svg>
            <span className="rail-button__label" aria-hidden="true">{label}</span>
          </button>
        ))}
      </nav>
      <aside className="main-layout__sidebar" aria-label="Panel de navegación">
        <div className="main-layout__sidebar-content">
          <div className="main-layout__channels" hidden={section !== 'channels'}>
            {panel('channels')}
          </div>
          {section === 'direct' && (
            <section>
              <h2 className="workspace-title">Mensajes directos</h2>
              <p className="workspace-hint">Próximamente.</p>
            </section>
          )}
          <div hidden={section !== 'friends'}>
            <h2 className="workspace-title">Amigos</h2>
            {panel('connection')}
          </div>
          {section === 'help' && (
            <section>
              <h2 className="workspace-title">Ayuda</h2>
              <p className="workspace-hint">Selecciona un canal para abrir su historial. Para unirte a otro canal, pulsa + junto a Canales y pega su ID.</p>
            </section>
          )}
          {section === 'mods' && (
            <section className="workspace-mods" aria-labelledby="workspace-mods-heading">
              <h2 className="workspace-title" id="workspace-mods-heading">Mods</h2>
              <button type="button" className="btn btn--secondary" onClick={onReloadMods}>Actualizar mods</button>
              <button type="button" className="btn btn--secondary" onClick={onOpenMods}>Abrir carpeta de mods</button>
            </section>
          )}
          {section === 'settings' && <h2 className="workspace-title">Configuración</h2>}
        </div>
        {panel('nodeInfo')}
        {enabled.voice !== false && voiceDock}
      </aside>
      <div className="main-layout__header">{header}{status}</div>
      <main className="main-layout__chat">
        {panel('voice')}
        <h2 className="main-layout__chat-title" id="general-chat" tabIndex={-1}>Chat general</h2>
        {chat}
      </main>
      <aside className="main-layout__context" aria-label="Secciones del canal">
        {enabled.voice !== false && (
          <section className="channel-section" aria-labelledby="channel-voice-heading">
            <h2 className="channel-section__heading" id="channel-voice-heading">Canales de voz</h2>
            <a className="channel-section__link" href="#general-voice">
              <span aria-hidden="true">♪</span>
              <span>
                Sala general
                <small>{voiceActive ? 'En llamada' : 'Disponible'}</small>
              </span>
            </a>
          </section>
        )}
        <section className="channel-section" aria-labelledby="channel-chat-heading">
          <h2 className="channel-section__heading" id="channel-chat-heading">Tipos de chat</h2>
          <a className="channel-section__link" href="#general-chat">
            <span aria-hidden="true">#</span>
            General
          </a>
        </section>
        {enabled.users !== false && (
          <section className="channel-section" aria-labelledby="channel-users-heading">
            {panel('users')}
          </section>
        )}
        {leaveChannel && (
          <Button
            className="channel-leave"
            variant="danger"
            size="sm"
            onClick={() => {
              setChannelToLeave(leaveChannel);
              leaveDialog.current.showModal();
            }}
          >
            Abandonar canal
          </Button>
        )}
      </aside>
      <dialog
        ref={leaveDialog}
        className="settings-modal channel-leave-dialog"
        aria-labelledby="channel-leave-title"
        onCancel={(event) => { if (leaving) event.preventDefault(); }}
      >
        <h2 id="channel-leave-title">¿Estás seguro de abandonar el canal?</h2>
        <div className="channel-leave-dialog__actions">
          <Button variant="secondary" autoFocus disabled={leaving} onClick={() => leaveDialog.current.close()}>No</Button>
          <Button
            variant="danger"
            disabled={leaving || !channelToLeave}
            onClick={async () => {
              setLeaving(true);
              try {
                await channelToLeave.leave(channelToLeave.code);
                leaveDialog.current.close();
              } finally {
                setLeaving(false);
              }
            }}
          >
            Sí
          </Button>
        </div>
      </dialog>
    </div>
  );
}

import { useRef, useState } from 'react';
import { Button } from '../atoms';
import { friendsIcon, messagesIcon } from '../atoms/navigationIcons';
import { FriendsSidebar, FriendsWorkspace } from '../organisms/FriendsView';
import { DirectMessageHeader, DirectMessageWorkspace, DirectMessagesSidebar, DirectSharedItems } from '../organisms/DirectMessagesView';
import { ProfileHeader, ProfileSidebar, ProfileWorkspace } from '../organisms/ProfileView';

const navigation = [
  { id: 'channels', label: 'Canales', icon: 'M3 4h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H7l-4 4V4Zm16 5h2v12l-4-4H9' },
  { id: 'friends', label: 'Amigos', icon: friendsIcon },
  { id: 'profile', label: 'Perfil', icon: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 20v-1c0-2.8 3.6-5 8-5s8 2.2 8 5v1H4Z' },
  { id: 'direct', label: 'Mensajes directos', icon: messagesIcon },
  { id: 'mods', label: 'Mods', icon: 'M2 6h20v2a4 4 0 0 1-4 4h-2l-1 3 3 2v3H6v-3l3-2v-2C5 12 2 9 2 6Z' },
  { id: 'help', label: 'Ayuda', icon: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM9.5 9a2.5 2.5 0 1 1 4.3 1.7c-1.1.9-1.8 1.3-1.8 2.8m0 3h.01' },
  { id: 'settings', label: 'Configuración', icon: 'm10 3-.6 2.5-1.8 1-2.5-.8-2 3.4L5 11v2l-1.9 1.9 2 3.4 2.5-.8 1.8 1L10 21h4l.6-2.5 1.8-1 2.5.8 2-3.4L19 13v-2l1.9-1.9-2-3.4-2.5.8-1.8-1L14 3h-4Zm5 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z' },
];

export function MainLayout({ layout, header, status, panels, chat, friends, profileView, voiceRooms, selectedVoiceRoom, onSelectVoiceRoom, voiceDock, leaveChannel, onManageChannel, previewTextRooms, onReloadMods, onOpenMods }) {
  const { sidebarPosition = 'left', panels: enabled = {} } = layout;
  const [section, setSection] = useState('channels');
  const [railExpanded, setRailExpanded] = useState(false);
  const [friendSearch, setFriendSearch] = useState('');
  const [directSearch, setDirectSearch] = useState('');
  const [directCode, setDirectCode] = useState('');
  const [channelToLeave, setChannelToLeave] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const leaveDialog = useRef(null);
  const confirmLeave = () => {
    setChannelToLeave(leaveChannel);
    leaveDialog.current.showModal();
  };
  const panel = (key) => enabled[key] !== false && panels[key];
  const friendsOpen = section === 'friends';
  const directOpen = section === 'direct';
  const profileOpen = section === 'profile';
  const showChannel = !friendsOpen && !directOpen && !profileOpen;
  const directPeers = directOpen ? friends.filter((user) => !user.self && user.code) : [];
  const directPeer = directPeers.find((user) => user.code === directCode) ?? directPeers[0];
  const friendTerm = friendSearch.trim().toLowerCase();
  const visibleFriends = friends.filter(({ name, code }) =>
    !friendTerm || [name, code].some((value) => value?.toLowerCase().includes(friendTerm))
  );

  return (
    <div className={`main-layout main-layout--sidebar-${sidebarPosition}`} data-rail-expanded={railExpanded} data-section={section} data-show-voice-list={Boolean(showChannel && (onManageChannel || (enabled.voice !== false && voiceRooms.length > 1)))}>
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
            aria-pressed={section === id}
            title={label}
            onClick={() => setSection(id)}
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
          {directOpen && (
            <DirectMessagesSidebar peers={directPeers} peer={directPeer} search={directSearch} onSearch={setDirectSearch} onSelect={setDirectCode} />
          )}
          {friendsOpen && (
            <FriendsSidebar users={visibleFriends} search={friendSearch} onSearch={setFriendSearch} connection={panel('connection')} />
          )}
          {profileOpen && <ProfileSidebar profile={profileView} contacts={friends.filter((user) => !user.self && user.code)} onNavigate={setSection} />}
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
      <div className="main-layout__header">
        {friendsOpen ? (
          <div className="friends-header">
            <h1>Red de Amigos P2P</h1>
            <p>Contactos y conexiones directas WebRTC</p>
          </div>
        ) : directOpen ? <DirectMessageHeader peer={directPeer} /> : profileOpen ? <ProfileHeader username={profileView.username} /> : <>{header}{status}</>}
      </div>
      {friendsOpen && <FriendsWorkspace users={visibleFriends} />}
      {directOpen && <DirectMessageWorkspace peer={directPeer} />}
      {profileOpen && <ProfileWorkspace profile={profileView} />}
      <main className="main-layout__chat" hidden={!showChannel}>
        {panel('voice')}
        <div className="main-layout__chat-heading">
          <h2 className="main-layout__chat-title" id="general-chat" tabIndex={-1}>Chat general</h2>
          {leaveChannel && (
            <Button className="channel-leave--compact" variant="ghost" size="sm" onClick={confirmLeave}>Abandonar canal</Button>
          )}
        </div>
        {chat}
      </main>
      {directOpen && <DirectSharedItems />}
      <aside className="main-layout__context" aria-label="Secciones del canal" hidden={!showChannel}>
        {enabled.voice !== false && (
          <section className="channel-section" aria-labelledby="channel-voice-heading">
            <div className="channel-admin-context-heading">
              <h2 className="channel-section__heading" id="channel-voice-heading">Salas de voz <span>{voiceRooms.length}</span></h2>
              {onManageChannel && <Button className="voice-room-add" size="sm" variant="ghost" title="Nueva sala de voz" aria-label="Nueva sala de voz" onClick={() => onManageChannel('voice-create')}>+</Button>}
            </div>
            {voiceRooms.map((room) => (
              <button key={room.id} type="button" className="voice-room-row" aria-pressed={selectedVoiceRoom === room.id} disabled={room.locked} onClick={() => onSelectVoiceRoom(room)}>
                <span aria-hidden="true">{room.access && room.access !== 'Público' ? '🔒' : room.icon || '♪'}</span>
                <span><strong>{room.name}</strong><small>{room.count}/{room.limit} usuarios{room.locked ? ' · Restringida' : ''}</small></span>
              </button>
            ))}
          </section>
        )}
        <section className="channel-section" aria-labelledby="channel-chat-heading">
          <div className="channel-admin-context-heading">
            <h2 className="channel-section__heading" id="channel-chat-heading">Canales de texto</h2>
            {onManageChannel && <Button size="sm" variant="ghost" title="Nuevo canal de texto" aria-label="Nuevo canal de texto" onClick={() => onManageChannel('text-create')}>+</Button>}
          </div>
          <a className="channel-section__link" href="#general-chat">
            <span aria-hidden="true">#</span>
            General
          </a>
          {previewTextRooms.map((room) => (
            <div key={room.id} className="voice-room-preview">
              <span aria-hidden="true">#</span>
              <div><strong>{room.name}</strong><small>{room.type} · Simulación</small></div>
            </div>
          ))}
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
            onClick={confirmLeave}
          >
            Abandonar canal
          </Button>
        )}
        {onManageChannel && <Button className="channel-settings-footer" size="sm" variant="secondary" onClick={() => onManageChannel('general')}>Configuración del canal</Button>}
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
            {leaving ? 'Abandonando…' : 'Sí'}
          </Button>
        </div>
      </dialog>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Button } from '../atoms';
import { AnchoredPopover } from '../atoms/AnchoredPopover';
import { friendsIcon, messagesIcon, voiceVisibilityIcons } from '../atoms/navigationIcons';
import { FriendsSidebar, FriendsWorkspace } from '../organisms/FriendsView';
import { TextRoomIcon } from '../organisms/ChannelChatWorkspace';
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

export function MainLayout({ layout, header, status, panels, chat, friends, serverStarted, connectedCount, profileView, voiceRooms, selectedVoiceRoom, onSelectVoiceRoom, voiceDock, leaveChannel, onManageChannel, textRooms, selectedChat, onSelectTextChat, onReloadMods, onOpenMods }) {
  const { sidebarPosition = 'left', panels: enabled = {} } = layout;
  const [section, setSection] = useState('channels');
  const [railExpanded, setRailExpanded] = useState(false);
  const [contextPinned, setContextPinned] = useState(false);
  const [contextHovered, setContextHovered] = useState(false);
  const [contextPeek, setContextPeek] = useState(false);
  const contextToggle = useRef(null);
  const contextOpen = contextPinned || contextHovered || contextPeek;
  useEffect(() => {
    if (serverStarted) setContextPeek(true);
  }, [serverStarted]);
  const [friendSearch, setFriendSearch] = useState('');
  const [directSearch, setDirectSearch] = useState('');
  const [directCode, setDirectCode] = useState('');
  const [channelToLeave, setChannelToLeave] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const leaveDialog = useRef(null);
  const chatArea = useRef(null);
  const splitter = useRef(null);
  const dragOffset = useRef(0);
  const [splitHeight, setSplitHeight] = useState(0);
  const [voiceRatio, setVoiceRatio] = useState(0.34);
  const confirmLeave = () => {
    setChannelToLeave(leaveChannel);
    leaveDialog.current.showModal();
  };
  const panel = (key) => enabled[key] !== false && panels[key];
  const friendsOpen = section === 'friends';
  const directOpen = section === 'direct';
  const profileOpen = section === 'profile';
  const showChannel = !friendsOpen && !directOpen && !profileOpen;
  useEffect(() => {
    if (showChannel) return;
    setContextHovered(false);
    setContextPeek(false);
  }, [showChannel]);
  const voicePanel = panel('voice');
  const hasVoice = Boolean(voicePanel);
  const hasSplit = hasVoice && Boolean(selectedChat);
  useEffect(() => {
    if (!hasSplit || !showChannel) return;
    const area = chatArea.current;
    const measure = () => setSplitHeight(Math.max(0, area.clientHeight - splitter.current.offsetHeight));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, [hasSplit, showChannel]);
  const minVoiceHeight = Math.round(Math.min(240, splitHeight * 0.55));
  const maxVoiceHeight = splitHeight - Math.round(Math.min(148, splitHeight * 0.38));
  const clampVoiceHeight = (height) => Math.max(minVoiceHeight, Math.min(maxVoiceHeight, Math.round(height)));
  const voiceHeight = clampVoiceHeight(splitHeight * voiceRatio);
  const resizeVoice = (height) => {
    if (splitHeight > 0) setVoiceRatio(clampVoiceHeight(height) / splitHeight);
  };
  const directPeers = directOpen ? friends.filter((user) => !user.self && user.code) : [];
  const directPeer = directPeers.find((user) => user.code === directCode) ?? directPeers[0];
  const friendTerm = friendSearch.trim().toLowerCase();
  const visibleFriends = friends.filter(({ name, code }) =>
    !friendTerm || [name, code].some((value) => value?.toLowerCase().includes(friendTerm))
  );
  const openDirect = (code) => {
    setDirectSearch('');
    setDirectCode(code);
    setSection('direct');
  };
  const renderChannelMenu = (sectionName, room) => onManageChannel && (
    <AnchoredPopover label={`Opciones de ${room.name}`} trigger="⋮" triggerClassName="context-icon-button" className="member-menu">
      {(close) => <Button variant="ghost" size="sm" onClick={() => { close(); onManageChannel(sectionName, room.id); }}>Editar y configurar</Button>}
    </AnchoredPopover>
  );

  return (
    <div className={`main-layout main-layout--sidebar-${sidebarPosition}`} data-rail-expanded={railExpanded} data-section={section} data-context-mode={showChannel ? (contextPinned ? 'pinned' : 'peek') : undefined}>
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
      <main ref={chatArea} className="main-layout__chat" hidden={!showChannel} data-split={hasSplit} data-chat-open={Boolean(selectedChat)}
        style={hasSplit && splitHeight > 0 ? { '--voice-panel-height': `${voiceHeight}px` } : undefined}>
        {voicePanel}
        {hasSplit && (
          <div ref={splitter} className="main-layout__splitter" role="separator" tabIndex={0}
            aria-label="Altura del área de voz" aria-orientation="horizontal" aria-controls="general-voice"
            aria-valuemin={minVoiceHeight} aria-valuemax={maxVoiceHeight} aria-valuenow={voiceHeight}
            aria-valuetext={splitHeight ? `${Math.round(voiceHeight / splitHeight * 100)} % para voz` : undefined}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              dragOffset.current = event.clientY - event.currentTarget.getBoundingClientRect().top;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
              resizeVoice(event.clientY - chatArea.current.getBoundingClientRect().top - dragOffset.current);
            }}
            onKeyDown={(event) => {
              const heights = { ArrowUp: voiceHeight - 16, ArrowDown: voiceHeight + 16, Home: minVoiceHeight, End: maxVoiceHeight };
              if (!Object.hasOwn(heights, event.key)) return;
              event.preventDefault();
              resizeVoice(heights[event.key]);
            }}
          />
        )}
        {selectedChat && chat}
      </main>
      {directOpen && <DirectSharedItems />}
      {showChannel && (
        <div className="channel-context" data-open={contextOpen} data-pinned={contextPinned}
          onPointerEnter={(event) => { if (event.pointerType === 'mouse') setContextHovered(true); }}
          onPointerLeave={(event) => {
            if (event.pointerType !== 'mouse') return;
            setContextHovered(false);
            setContextPeek(false);
          }}
          onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setContextPeek(false); }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || contextPinned || event.currentTarget.querySelector(':popover-open')) return;
            setContextPeek(false);
            setContextHovered(false);
            contextToggle.current?.focus();
          }}>
          {!contextPinned && (
            <Button ref={contextToggle} className="channel-context__trigger" variant="ghost" size="sm" title="Panel del canal"
              aria-label={`Panel del canal · ${connectedCount} conectados`} aria-controls="channel-context-panel" aria-expanded={contextOpen}
              onClick={() => setContextPeek((open) => !open)}>
              ‹
            </Button>
          )}
          <aside className="main-layout__context channel-context__panel" id="channel-context-panel" aria-labelledby="channel-context-heading">
            <header className="channel-context__header">
              <h2 id="channel-context-heading">Configuración del canal</h2>
              <Button className="context-icon-button channel-context__pin" variant="ghost" size="sm"
                title={contextPinned ? 'Desfijar panel' : 'Fijar panel'} aria-label="Fijar panel" aria-pressed={contextPinned}
                onClick={(event) => {
                  setContextPeek(contextPinned && event.detail === 0);
                  setContextPinned((pinned) => !pinned);
                }}>
                <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m11 3 6 6-3 1-2 2v3l-2 1-6-6 1-2h3l2-2zM7 13l-4 4" />
                </svg>
              </Button>
              {onManageChannel && (
                <Button className="context-icon-button" variant="ghost" size="sm" title="Administración del canal"
                  aria-label="Administración del canal" aria-haspopup="dialog" onClick={() => onManageChannel('general')}>⋮</Button>
              )}
            </header>
            <div className="channel-context__body">
              {enabled.voice !== false && (
                <section className="channel-section" aria-labelledby="channel-voice-heading">
                  <div className="channel-admin-context-heading">
                    <h2 className="channel-section__heading" id="channel-voice-heading">Canales de voz <span>{voiceRooms.length}</span></h2>
                    {onManageChannel && <Button className="context-icon-button context-add" size="sm" variant="ghost" title="Crear canal de voz" aria-label="Crear canal de voz" onClick={() => onManageChannel('voice-create')} />}
                  </div>
                  {voiceRooms.map((room) => (
                    <div key={room.id} className="context-room context-room--voice" data-selected={selectedVoiceRoom === room.id}>
                    <button type="button" className="voice-room-row" aria-label={`${room.name}, ${room.count + room.simulatedCount} de ${room.limit}${room.locked ? ', acceso restringido' : ''}`} aria-pressed={selectedVoiceRoom === room.id} disabled={room.locked} onClick={() => onSelectVoiceRoom(room)}>
                      <span aria-hidden="true" title={room.access}>
                        {room.icon || '♪'}
                      </span>
                      <span className="voice-room-row__identity">
                        <strong title={room.name}>{room.name}</strong>
                        {room.access && room.access !== 'Público' && (
                          <svg className="voice-room-row__access" role="img" aria-label={room.access} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <title>{room.access}</title><path d={voiceVisibilityIcons[room.access]} />
                          </svg>
                        )}
                      </span>
                      <small>{room.count + room.simulatedCount}/{room.limit}</small>
                    </button>
                    {room.id && renderChannelMenu('voice', room)}
                    </div>
                  ))}
                </section>
              )}
              <section className="channel-section" aria-labelledby="channel-chat-heading">
                <div className="channel-admin-context-heading">
                  <h2 className="channel-section__heading" id="channel-chat-heading">Chats <span>{textRooms.length}</span></h2>
                  {onManageChannel && <Button className="context-icon-button context-add" size="sm" variant="ghost" title="Crear chat" aria-label="Crear chat" onClick={() => onManageChannel('text-create')} />}
                </div>
                {textRooms.map((room) => (
                  <div key={room.id} className="context-room context-room--voice" data-selected={selectedChat?.id === room.id}>
                    <button type="button" className="voice-room-row text-room-row" aria-pressed={selectedChat?.id === room.id} onClick={() => onSelectTextChat(room.id)}>
                      <TextRoomIcon room={room} />
                      <span className="voice-room-row__identity"><strong title={room.name}>{room.name}</strong></span>
                    </button>
                    {renderChannelMenu('text', room)}
                  </div>
                ))}
              </section>
              {enabled.users !== false && <div className="channel-section">{panels.users(openDirect)}</div>}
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
            </div>
          </aside>
        </div>
      )}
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

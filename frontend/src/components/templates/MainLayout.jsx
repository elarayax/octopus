import { useEffect, useRef, useState } from 'react';
import octopusLogo from '../../assets/images/octopus-logo.png';
import { Button } from '../atoms';
import { AnchoredPopover } from '../atoms/AnchoredPopover';
import { friendsIcon, messagesIcon, voiceVisibilityIcons } from '../atoms/navigationIcons';
import { friendIdentity, FriendsHeader, FriendsSidebar, FriendsWorkspace, PeerAvatar } from '../organisms/FriendsView';
import { ListFriendContacts, SetFriendContact } from '../../../wailsjs/go/main/App';
import { EventsOn } from '../../../wailsjs/runtime/runtime';
import { TextRoomIcon } from '../organisms/ChannelChatWorkspace';
import { DirectMessageHeader, DirectMessageWorkspace, DirectMessagesSidebar, DirectSharedItems, useDirectMessages } from '../organisms/DirectMessagesView';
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

function ChannelContextSummary({ voiceCount, chatCount, activeMembers }) {
  const sections = [
    { id: 'voice', label: 'Voz', count: voiceCount, icon: 'M3 9v6h4l5 4V5L7 9H3Zm13 0a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12' },
    { id: 'chat', label: 'Chat', count: chatCount, icon: 'm10 3-4 18m12-18-4 18M4 9h17M3 15h17' },
    { id: 'users', label: 'Activos', count: activeMembers?.length, icon: friendsIcon },
  ];
  return (
    <div className="channel-context__summary">
      {sections.filter(({ count }) => count != null).map(({ id, label, count, icon }) => (
        <div key={id} className={`channel-context__metric channel-context__metric--${id}`}>
          <span className="channel-context__metric-icon">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>
            <span className="channel-context__badge">{count}</span>
          </span>
          <span className="channel-context__metric-label">{label}</span>
          {id === 'users' && activeMembers.length > 0 && (
            <div className="channel-context__avatars" aria-hidden="true">
              {activeMembers.slice(0, 3).map((user) => (
                <PeerAvatar key={user.code || (user.self ? 'self' : user.name)} user={user} />
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function MainLayout({ layout, header, status, panels, chat, friends, profileView, voiceRooms, selectedVoiceRoom, onSelectVoiceRoom, voiceDock, leaveChannel, onManageChannel, textRooms, selectedChat, onSelectTextChat, activeMembers, onReloadMods, onOpenMods }) {
  const { sidebarPosition = 'left', panels: enabled = {} } = layout;
  const [section, setSection] = useState('channels');
  const [contextPinned, setContextPinned] = useState(false);
  const [friendSection, setFriendSection] = useState('all');
  const [friendLookup, setFriendLookup] = useState('');
  const [friendQueries, setFriendQueries] = useState({});
  const [directCode, setDirectCode] = useState('');
  const [directSearchOpen, setDirectSearchOpen] = useState(false);
  const [directSearchQuery, setDirectSearchQuery] = useState('');
  const [friendContacts, setFriendContacts] = useState([]);
  const [requestError, setRequestError] = useState('');
  useEffect(() => {
    let current = true;
    let revision = 0;
    const refresh = async () => {
      const requested = ++revision;
      try {
        const contacts = await ListFriendContacts();
        if (current && requested === revision) setFriendContacts(contacts ?? []);
      } catch (error) {
        if (current && requested === revision) setRequestError(String(error));
      }
    };
    const unsubscribe = EventsOn('direct_messages_changed', refresh);
    refresh();
    return () => { current = false; unsubscribe(); };
  }, []);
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
  const modsOpen = section === 'mods';
  const showChannel = !friendsOpen && !directOpen && !profileOpen && !modsOpen;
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
  const contactsByCode = new Map(friendContacts.map((contact) => [contact.code, contact]));
  const ownCode = profileView.code;
  const allFriends = friends.filter((user) => user.self || !ownCode || user.code !== ownCode)
    .map((user) => ({ ...user, status: contactsByCode.get(user.code)?.status }));
  const knownCodes = new Set(friends.map(({ code }) => code));
  allFriends.push(...friendContacts.filter(({ code }) => code !== ownCode && !knownCodes.has(code)));
  const incoming = allFriends.filter(({ status }) => status === 'incoming');
  const pending = allFriends.filter(({ status }) => status === 'incoming' || status === 'outgoing');
  const directPeers = directOpen ? allFriends.filter((user) => !user.self && user.code &&
    user.status !== 'blocked' && (knownCodes.has(user.code) || user.status === 'accepted')) : [];
  const directPeer = directPeers.find((user) => user.code === directCode);
  const { messages: directMessages, sharedMessages, loadOlder, unread: directUnread, error: directError } = useDirectMessages(directPeer?.code, directSearchOpen);
  const unreadTotal = Object.entries(directUnread).reduce((count, [code, pending]) =>
    count + (contactsByCode.get(code)?.status === 'blocked' ? 0 : pending), 0);
  const visibleFriends = allFriends.filter((user) => !user.self && user.code && user.code !== ownCode &&
    user.status !== 'removed' && user.status !== 'blocked');
  const openDirect = (code) => {
    setDirectSearchOpen(false);
    setDirectSearchQuery('');
    setDirectCode(code);
    setSection('direct');
  };
  const renderChannelMenu = (sectionName, room) => {
    const canEdit = Boolean(onManageChannel && room.id);
    const voice = sectionName === 'voice';
    const canOpen = !voice || !room.locked;
    if (!canEdit && !canOpen) return null;
    return (
      <AnchoredPopover label={`Opciones de ${room.name}`} trigger={canEdit ? '⋮' : undefined}
        triggerClassName="context-icon-button" className="member-menu" contextTarget=".context-room">
        {(close) => <>
          {canOpen && <Button variant="ghost" size="sm" onClick={() => {
            close();
            if (voice) onSelectVoiceRoom(room);
            else onSelectTextChat(room.id);
          }}>{voice ? 'Seleccionar sala' : 'Abrir chat'}</Button>}
          {canEdit && <Button variant="ghost" size="sm" onClick={() => {
            close();
            onManageChannel(sectionName, room.id);
          }}>Editar y configurar</Button>}
        </>}
      </AnchoredPopover>
    );
  };
  const renderSectionMenu = (label, actions, contextTarget) => onManageChannel && (
    <AnchoredPopover label={label} className="member-menu" contextTarget={contextTarget}>
      {(close) => actions.map(([id, title]) => (
        <Button key={id} variant="ghost" size="sm" onClick={() => { close(); onManageChannel(id); }}>{title}</Button>
      ))}
    </AnchoredPopover>
  );

  return (
    <div className={`main-layout main-layout--sidebar-${sidebarPosition}`} data-section={section} data-context-mode={showChannel ? (contextPinned ? 'pinned' : 'peek') : undefined}>
      <nav className="main-layout__rail" aria-label="Navegación principal">
        <div className="rail-brand">
          <span className="main-layout__logo">
            <img src={octopusLogo} alt="Octopus" />
          </span>
          <span className="rail-brand__name" aria-hidden="true">Octopus</span>
        </div>
        {navigation.map(({ id, label, icon }) => (
          <button
            key={id}
            type="button"
            className={`rail-button rail-button--${id}`}
            aria-label={id === 'direct' && unreadTotal ? `${label} (${unreadTotal} sin leer)` : label}
            aria-pressed={section === id}
            title={label}
            onClick={() => setSection(id)}
          >
            <svg className="rail-button__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d={icon} />
            </svg>
            <span className="rail-button__label" aria-hidden="true">{label}</span>
            {id === 'direct' && unreadTotal > 0 && <span className="direct-unread-dot" aria-hidden="true" />}
          </button>
        ))}
      </nav>
      <aside className="main-layout__sidebar" aria-label="Panel de navegación">
        <div className="main-layout__sidebar-content">
          <div className="main-layout__channels" hidden={section !== 'channels'}>
            {panel('channels')}
          </div>
          {directOpen && (
            <DirectMessagesSidebar peers={directPeers} peer={directPeer} onSelect={(code) => { setDirectCode(code); setDirectSearchOpen(false); setDirectSearchQuery(''); }} unread={directUnread}
              onNew={() => { setFriendSection('all'); setSection('friends'); }} />
          )}
          {friendsOpen && (
            <FriendsSidebar section={friendSection} onSelect={setFriendSection} users={visibleFriends} />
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
        {!modsOpen && enabled.voice !== false && voiceDock}
      </aside>
      {!modsOpen && <div className="main-layout__header">
        {friendsOpen ? (
          <FriendsHeader section={friendSection} />
        ) : directOpen ? <DirectMessageHeader peer={directPeer} searchOpen={directSearchOpen} searchQuery={directSearchQuery} onSearchQuery={setDirectSearchQuery}
          onToggleSearch={() => { setDirectSearchOpen((open) => !open); setDirectSearchQuery(''); }} /> : profileOpen ? <ProfileHeader username={profileView.username} /> : <>{header}{status}</>}
      </div>}
      {friendsOpen ? <FriendsWorkspace key={friendSection + friendLookup} section={friendSection} lookup={friendSection === 'add' ? friendLookup : ''}
        listQuery={friendQueries[friendSection] || ''} onListQuery={(value) => setFriendQueries((previous) => ({ ...previous, [friendSection]: value }))}
        onFind={(code) => { setFriendLookup(code); setFriendSection('add'); }}
        users={visibleFriends} onDirect={openDirect} onContactAction={SetFriendContact} ownCode={ownCode} />
        : profileOpen ? <ProfileWorkspace profile={profileView} />
        : directOpen ? <DirectMessageWorkspace key={directPeer?.code} peer={directPeer} messages={directMessages} historyError={directError} searchOpen={directSearchOpen} onLoadOlder={loadOlder}
          searchQuery={directSearchQuery} onSearchQuery={setDirectSearchQuery}
        requests={incoming} requestError={requestError} onRequestAction={async (contact, action) => {
          setRequestError('');
          try {
            await SetFriendContact(contact.code, contact.name, action);
            if (action === 'accept') openDirect(contact.code);
          } catch (error) {
            setRequestError(String(error));
          }
        }} /> : null}
      <main ref={chatArea} className="main-layout__chat" hidden={!showChannel} data-split={hasSplit} data-chat-open={Boolean(selectedChat)}
        style={hasSplit && splitHeight > 0 ? { '--voice-panel-height': `${voiceHeight}px` } : undefined}>
        {voicePanel}
        {showChannel && hasSplit && (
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
        {showChannel && selectedChat && chat}
      </main>
      {directOpen && <DirectSharedItems key={directPeer?.code} messages={sharedMessages} />}
      {showChannel && (
        <div className="channel-context" data-pinned={contextPinned} tabIndex={0} aria-label="Panel del canal"
          onContextMenu={(event) => event.preventDefault()}>
          {!contextPinned && (
            <div className="channel-context__rail">
              <ChannelContextSummary voiceCount={enabled.voice !== false ? voiceRooms.length : undefined}
                chatCount={textRooms.length} activeMembers={enabled.users !== false ? activeMembers : undefined} />
            </div>
          )}
          <aside className="main-layout__context channel-context__panel" id="channel-context-panel" aria-labelledby="channel-context-heading">
            <header className="channel-context__header">
              <h2 id="channel-context-heading">Configuración del canal</h2>
              <Button className="context-icon-button channel-context__pin" variant="ghost" size="sm"
                title={contextPinned ? 'Desfijar panel' : 'Fijar panel'} aria-label="Fijar panel" aria-pressed={contextPinned}
                onClick={() => setContextPinned((pinned) => !pinned)}>
                <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M6 4h8l-1 2v3l2 2v2H5v-2l2-2V6L6 4ZM10 13v5" />
                </svg>
              </Button>
              {onManageChannel && (
                <Button className="context-icon-button" variant="ghost" size="sm" title="Administración del canal"
                  aria-label="Administración del canal" aria-haspopup="dialog" onClick={() => onManageChannel('general')}>⋮</Button>
              )}
              {renderSectionMenu('Opciones del canal', [['general', 'Administración del canal']], '.channel-context__header')}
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
                    {renderChannelMenu('voice', room)}
                    </div>
                  ))}
                  {renderSectionMenu('Opciones de voz', [['voice-create', 'Crear canal de voz'], ['voice', 'Administrar salas']], 'section')}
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
                {renderSectionMenu('Opciones de chats', [['text-create', 'Crear chat'], ['text', 'Administrar chats']], 'section')}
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

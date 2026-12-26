import { lazy, Suspense, useState, useCallback, useEffect, useRef } from 'react';
import { useToast, useMods, useProfile, useP2P, useChat, useVoiceCall, useUsers, useChannel, useChannels } from '../hooks';
import {
  GetChannelAdministration, SaveChannelAdministration,
  GetLocalTextHistory, GetMemberRoles, GetTextChats, GetVoiceSpaces, ModerateMember,
  ChangeOwnChatMessage, SaveTextChats, SendLocalChatAttachment, SendLocalText, SetChannelIconFromDialog, SetFriendContact, SetVoiceAvailability, UpdateMemberRoles, UpdateVoiceSpaces,
} from '../../wailsjs/go/main/App';
import { EventsOn } from '../../wailsjs/runtime/runtime';
import { Toast } from '../components/atoms';
import {
  AppHeader,
  StatusBar,
  VoicePanel,
  UsersPanel,
  ChannelsPanel,
  NodeInfoCard,
  ChatInput,
} from '../components/organisms';
import { MainLayout } from '../components/templates';
import { VoiceDock } from '../components/organisms/VoiceDock';
import { ChannelAdmin } from '../components/organisms/ChannelAdmin';
import { ChannelChatWorkspace } from '../components/organisms/ChannelChatWorkspace';
import { isChatImage, readChatAttachment } from '../components/organisms/chatAttachments';
import { defaultVoiceRoom as personalVoiceRoom, initialAdminPreview } from '../components/organisms/channelAdminPreview';
import { useVideoCall } from '../hooks/useVideoCall';
import { useScreenShare } from '../hooks/useScreenShare';

const LiveKitBeta = lazy(() => import('../components/organisms/LiveKitBeta'));
const liveKitTokenEndpoint = import.meta.env.OCTOPUS_LIVEKIT_LOCAL
  ? '/__octopus/livekit-token'
  : import.meta.env.VITE_OCTOPUS_LIVEKIT_TOKEN_ENDPOINT;

function voiceRoomName(channelCode, roomId) {
  return channelCode && `octopus-beta-${channelCode}-${roomId || 'general'}`;
}

const previewBots = [1, 2].map((id) => ({
  code: `voice-preview-bot-${id}`,
  name: `Bot ${id}`,
  online: true,
  voiceSpace: '',
  voiceStatus: 'available',
  simulated: true,
}));

export default function ChatPage() {
  const { toast, notify } = useToast();
  const mods = useMods();
  const profile = useProfile({ notify });
  const p2p = useP2P({ notify });
  const voice = useVoiceCall({ notify });
  const video = useVideoCall({ notify, active: voice.active });
  const screen = useScreenShare({ notify });
  const leaveVoice = useCallback(() => {
    video.stop();
    screen.stop();
    voice.leave();
  }, [video.stop, screen.stop, voice.leave]);
  const call = { ...voice, leave: leaveVoice };
  const users = useUsers();
  const voiceMembers = users.users.filter((user) => !user.self && user.voiceStatus);
  const { channel, save: saveChannel } = useChannel();
  const channels = useChannels({
    onSwitch: users.refresh,
    notify,
    connectedCodes: p2p.peers,
    serverReady: Boolean(p2p.nodeInfo.code),
  });
  const chat = useChat({ notify, channel: channels.selectedCode });

  const lastVoiceChannel = useRef(channels.selectedCode);
  useEffect(() => {
    if (lastVoiceChannel.current && lastVoiceChannel.current !== channels.selectedCode && voice.active) {
      leaveVoice();
    }
    lastVoiceChannel.current = channels.selectedCode;
  }, [channels.selectedCode, voice.active, leaveVoice]);

  const [preferredPresence, setPreferredPresence] = useState('available');
  const [adminView, setAdminView] = useState(null);
  const [liveKitBetaRoom, setLiveKitBetaRoom] = useState(null);
  const [liveKitVoiceState, setLiveKitVoiceState] = useState(null);
  const [liveKitOccupancy, setLiveKitOccupancy] = useState(0);
  const [previewsByCode, setPreviewsByCode] = useState({});
  const [managedCodes, setManagedCodes] = useState({});
  const activeCode = channels.selectedCode;
  useEffect(() => {
    setLiveKitBetaRoom(null);
  }, [activeCode]);
  const ownsChannel = Boolean(activeCode && (activeCode === 'LOCAL' || activeCode === channels.personalCode));
  const simulatedMembers = import.meta.env.DEV && import.meta.env.VITE_OCTOPUS_VOICE_PREVIEW_BOTS === '1' &&
    activeCode && activeCode === channels.personalCode ? previewBots : [];
  const adminSection = adminView?.code === activeCode ? adminView.section : null;
  const setAdminSection = (section, item) => setAdminView(section ? { code: activeCode, section, item } : null);
  const [defaultPreview] = useState(initialAdminPreview);
  const adminPreview = previewsByCode[activeCode] ?? defaultPreview;
  const adminState = useRef({});
  const adminSaving = useRef(false);
  useEffect(() => {
    if (!ownsChannel) return;
    let alive = true;
    GetChannelAdministration(activeCode).then((raw) => {
      if (!alive) return;
      const value = raw ? { ...defaultPreview, ...JSON.parse(raw) } : defaultPreview;
      setManagedCodes((current) => ({ ...current, [activeCode]: Boolean(raw) }));
      adminState.current[activeCode] = value;
      setPreviewsByCode((current) => ({ ...current, [activeCode]: value }));
    }).catch((error) => { if (alive) notify(String(error), 'error'); });
    return () => { alive = false; };
  }, [activeCode, ownsChannel, defaultPreview, notify]);
  const [textCatalogs, setTextCatalogs] = useState({});
  const [selectedChats, setSelectedChats] = useState({});
  const [localHistory, setLocalHistory] = useState(null);
  const [textRevision, setTextRevision] = useState(0);
  const savingTextChats = useRef(false);
  const textRooms = textCatalogs[activeCode]?.length ? textCatalogs[activeCode] : defaultPreview.text;
  const selectedChatId = Object.hasOwn(selectedChats, activeCode) ? selectedChats[activeCode] : 'text-general';
  const selectedChat = textRooms.find(({ id }) => id === selectedChatId);
  const managedText = Boolean(managedCodes[activeCode] || (!ownsChannel && textCatalogs[activeCode]?.length));
  const localChatId = selectedChat && (selectedChat.id !== 'text-general' || managedText) ? selectedChat.id : null;
  const canWriteLocal = selectedChat?.permissions?.includes('Enviar texto');
  const canAttachLocal = ['Enviar imágenes', 'Enviar GIF', 'Adjuntar archivos'].some(
    (permission) => selectedChat?.permissions?.includes(permission),
  );
  const selectTextChat = (id) => setSelectedChats((current) => ({ ...current, [activeCode]: id }));

  useEffect(() => {
    if (!activeCode) return;
    let alive = true;
    const refresh = () => GetTextChats(activeCode).then((settings) => {
      const rooms = JSON.parse(settings);
      if (alive) setTextCatalogs((current) => ({ ...current, [activeCode]: rooms.length ? rooms : ownsChannel ? defaultPreview.text : [] }));
    }).catch((error) => { if (alive) notify(`No se pudieron cargar los chats: ${error}`, 'error'); });
    refresh();
    const off = EventsOn('admin_text_updated', (code) => { if (code === activeCode) { refresh(); setTextRevision((n) => n + 1); } });
    return () => { alive = false; off(); };
  }, [activeCode, ownsChannel, defaultPreview.text, notify]);

  useEffect(() => {
    if (!localChatId) return;
    let alive = true;
    GetLocalTextHistory(activeCode, localChatId).then((messages) => {
      if (alive) setLocalHistory({ channel: activeCode, id: localChatId, messages: messages ?? [] });
    }).catch((error) => { if (alive) notify(`No se pudo cargar el historial: ${error}`, 'error'); });
    return () => { alive = false; };
  }, [activeCode, localChatId, textRevision, notify]);

  const saveTextChats = async (rooms) => {
    if (savingTextChats.current) return false;
    if (!Object.hasOwn(textCatalogs, activeCode)) {
      notify('El catálogo de chats aún no está disponible.', 'error');
      return false;
    }
    savingTextChats.current = true;
    try {
      await SaveTextChats(activeCode, JSON.stringify(rooms));
      setTextCatalogs((current) => ({ ...current, [activeCode]: rooms }));
      return true;
    } catch (error) {
      notify(`No se pudieron guardar los chats: ${error}`, 'error');
      return false;
    } finally {
      savingTextChats.current = false;
    }
  };

  const sendLocalText = async (body) => {
    try {
      await SendLocalText(activeCode, localChatId, body);
      setTextRevision((revision) => revision + 1);
    } catch (error) {
      notify(`No se pudo guardar el mensaje: ${error}`, 'error');
      return false;
    }
  };
  const sendLocalAttachment = async (file) => {
    try {
      await SendLocalChatAttachment(activeCode, localChatId, file.name, await readChatAttachment(file), isChatImage(file));
      setTextRevision((revision) => revision + 1);
      return true;
    } catch (error) {
      notify(`No se pudo adjuntar el archivo: ${error}`, 'error');
      return false;
    }
  };
  const changeOwnMessage = async (id, action, text) => {
    await ChangeOwnChatMessage(activeCode, selectedChat.id, id, action, text);
    if (localChatId) setTextRevision((revision) => revision + 1);
    else chat.reload();
  };
  const [remoteRooms, setRemoteRooms] = useState(null);
  const [roomSelection, setRoomSelection] = useState(null);
  useEffect(() => {
    if (!ownsChannel) return;
    const rooms = adminPreview.voice.filter((room) => room.quickCreated || room.id === 'voice-general').map((room) => ({
      id: room.id === 'voice-general' ? '' : room.id, name: room.name, icon: room.icon || '♪', limit: room.limit, access: room.access,
      users: (room.users || '').split(',').map((code) => code.trim()).filter(Boolean),
      roles: room.roles, permissions: room.permissions, overrides: room.overrides,
    }));
    UpdateVoiceSpaces(activeCode, rooms).catch((err) => notify(`No se pudieron publicar las salas: ${err}`, 'error'));
  }, [activeCode, ownsChannel, adminPreview.voice, notify]);
  useEffect(() => {
    if (!activeCode || ownsChannel) return;
    let alive = true;
    const refresh = () => GetVoiceSpaces().then((rooms) => {
      if (alive) setRemoteRooms({ code: activeCode, rooms: rooms ?? [] });
    }).catch((error) => console.error('Salas de voz:', error));
    refresh();
    const off = EventsOn('voice_spaces_updated', refresh);
    return () => { alive = false; off(); };
  }, [activeCode, ownsChannel]);
  const voiceCatalog = ownsChannel
    ? adminPreview.voice.flatMap((room) => room.id === 'voice-general' ? [{ ...room, id: '' }] : room.quickCreated ? [room] : [])
    : remoteRooms?.code === activeCode ? remoteRooms.rooms : [];
  const voiceRooms = voiceCatalog.map((room) => ({
    ...room,
    count: liveKitBetaRoom === voiceRoomName(activeCode === 'LOCAL' ? channels.personalCode : activeCode, room.id)
      ? liveKitOccupancy : 0,
    simulatedCount: room.id === '' ? simulatedMembers.length : 0,
  }));
  const defaultVoiceRoom = voiceRooms.find(({ id }) => id === '') ?? voiceRooms.find(({ locked }) => !locked)
    ?? (ownsChannel ? personalVoiceRoom : { ...personalVoiceRoom, locked: true, name: 'Voz no disponible' });
  const selectedRoom = voiceRooms.find((room) => roomSelection?.code === activeCode && room.id === roomSelection.id) ?? defaultVoiceRoom;
  const betaChannelCode = activeCode === 'LOCAL' ? channels.personalCode : activeCode;
  const betaRoomName = voiceRoomName(betaChannelCode, selectedRoom.id);
  const liveKitOpen = Boolean(liveKitBetaRoom && liveKitBetaRoom === betaRoomName);
  const activeRoom = voiceRooms.find((room) => room.id === call.roomId) ?? defaultVoiceRoom;
  const displayedRoom = call.active ? activeRoom : selectedRoom;
  const voiceParticipants = [
    ...(call.active ? voiceMembers.filter((user) => (user.voiceSpace || '') === call.roomId) : []),
    ...(displayedRoom.id === '' ? simulatedMembers : []),
  ];
  const requestVoiceFriend = async (code, name) => {
    if (code === channels.personalCode) return;
    try {
      await SetFriendContact(code, name, 'request');
      notify(`Solicitud para ${name} en cola de entrega.`, 'success');
    } catch (error) {
      notify(String(error), 'error');
    }
  };
  const displayedCall = {
    ...call,
    join: () => {
      if (!betaRoomName || selectedRoom.locked) return;
      setLiveKitBetaRoom(betaRoomName);
    },
  };
  const setAdminPreview = async (update, action = 'Actualizó la administración') => {
    if (adminSaving.current || !adminState.current[activeCode]) return false;
    const next = update(adminState.current[activeCode]);
    adminSaving.current = true;
    try {
      await SaveChannelAdministration(activeCode, JSON.stringify(next), action);
      adminState.current[activeCode] = next;
      setManagedCodes((current) => ({ ...current, [activeCode]: true }));
      setPreviewsByCode((current) => ({ ...current, [activeCode]: next }));
      return true;
    } catch (error) {
      notify(String(error), 'error');
      return false;
    } finally { adminSaving.current = false; }
  };
  const canModerate = ownsChannel && p2p.nodeInfo.code === activeCode;
  const [remoteRoles, setRemoteRoles] = useState(null);
  useEffect(() => {
    if (!activeCode) return;
    if (canModerate) {
      const roles = Object.fromEntries(Object.entries(adminPreview.assignments).flatMap(([code, id]) => {
        const role = adminPreview.roles.find((candidate) => candidate.id === id);
        return role ? [[code, { id, name: role.name, color: role.color }]] : [];
      }));
      UpdateMemberRoles(activeCode, roles).catch((error) => notify(String(error), 'error'));
      return;
    }
    if (ownsChannel) return;
    let alive = true;
    const refresh = () => GetMemberRoles().then((roles) => {
      if (alive) setRemoteRoles({ code: activeCode, roles });
    }).catch((error) => console.error('Roles del canal:', error));
    refresh();
    const off = EventsOn('member_roles_updated', refresh);
    return () => { alive = false; off(); };
  }, [activeCode, canModerate, ownsChannel, adminPreview.assignments, adminPreview.roles, notify]);
  const assignRole = ownsChannel ? (user, role) => {
    if (!user.self && user.code && role !== 'owner' && adminPreview.roles.some(({ id }) => id === role)) {
      void setAdminPreview((current) => ({ ...current, assignments: { ...current.assignments, [user.code]: role } }), 'Asignó rol');
    }
  } : undefined;
  const moderateMember = canModerate ? async (user, action, destination = '') => {
    try {
      await ModerateMember(activeCode, user.code, action, destination);
      users.refresh();
    } catch (error) {
      notify(error?.message ?? String(error), 'error');
    }
  } : undefined;
  const applyModeration = call.applyModeration;
  useEffect(() => EventsOn('voice_moderated', (action, room, muted, deafened) => {
    if (action === 'disconnect') {
      setLiveKitBetaRoom(null);
      leaveVoice();
      notify('El propietario te desconectó del canal de voz.');
      return;
    }
    applyModeration(action, room, muted, deafened);
  }), [applyModeration, leaveVoice, notify]);
  useEffect(() => {
    setAdminView((view) => view?.code === activeCode && ownsChannel ? view : null);
  }, [activeCode, ownsChannel]);
  const presence = call.automaticPresence === 'busy'
    ? 'busy'
    : preferredPresence === 'available' && call.automaticPresence === 'away'
      ? 'away'
      : preferredPresence;

  const voiceMuted = liveKitVoiceState ? liveKitVoiceState.muted : call.active && call.muted;
  const voiceDeafened = liveKitVoiceState ? liveKitVoiceState.deafened : call.active && call.deafened;
  const channelMembers = users.users.map((user) => ({
    ...user,
    ...(user.self ? {
      code: channels.personalCode, voiceStatus: call.active || liveKitVoiceState ? presence : '', voiceSpace: liveKitVoiceState?.roomId ?? call.roomId,
      voiceMuted, voiceDeafened, adminMuted: call.moderation.muted, adminDeafened: call.moderation.deafened,
    } : {}),
    speaking: user.self ? liveKitVoiceState?.speaking ?? call.speaking : call.remoteSpeakers.has(user.code),
    role: ((!ownsChannel && remoteRoles?.code === activeCode && remoteRoles.roles?.[user.self ? channels.personalCode : user.code]) || adminPreview.roles.find(({ id }) => id === (
      (user.self && ownsChannel) || (!ownsChannel && !user.self && user.code === activeCode)
        ? 'owner' : ownsChannel ? (adminPreview.assignments[user.code] ?? 'member') : 'member'
    ))) ?? adminPreview.roles.find(({ id }) => id === 'member'),
  }));
  const memberPanel = {
    users: channelMembers, rooms: voiceRooms, roles: adminPreview.roles, onAssign: assignRole, onModerate: moderateMember,
  };
  const rolesByName = new Map();
  for (const { name, role } of channelMembers) {
    rolesByName.set(name, rolesByName.has(name) ? undefined : role);
  }
  useEffect(() => {
    SetVoiceAvailability(presence, voiceMuted, voiceDeafened).catch(() => notify('No se pudo compartir tu estado de voz', 'error'));
  }, [presence, voiceMuted, voiceDeafened, call.roomId, liveKitVoiceState?.roomId, notify]);

  const copyId = useCallback(
    async (code) => {
      try {
        await navigator.clipboard.writeText(code);
        notify(`¡ID Fijo "${code}" copiado al portapapeles!`, 'success');
      } catch {
        notify('No se pudo copiar el ID al portapapeles', 'error');
      }
    },
    [notify]
  );

  // Tras guardar nombre o foto, refrescar la lista de usuarios
  const handleSaveUsername = useCallback(async (name) => {
    const saved = await profile.save(name);
    if (saved) users.refresh();
    return saved;
  }, [profile, users]);

  const handlePickAvatar = useCallback(async () => {
    await profile.pickAvatar();
    users.refresh();
  }, [profile, users]);

  return (
    <>
      <MainLayout
        layout={mods.layout}
        friends={users.users.map((user) => user.self ? { ...user, code: channels.personalCode, voiceStatus: presence } : user)}
        profileView={{
          username: profile.username,
          avatar: profile.avatar,
          code: channels.personalCode,
          presence,
          onPresenceChange: setPreferredPresence,
          onSave: handleSaveUsername,
          onPickAvatar: handlePickAvatar,
        }}
        voiceRooms={voiceRooms}
        activeMembers={channelMembers.filter((user) => user.online)}
        selectedVoiceRoom={displayedRoom.id}
        onSelectVoiceRoom={(room) => {
          if (room.id !== selectedRoom.id) setLiveKitBetaRoom(null);
          setRoomSelection({ code: activeCode, id: room.id });
          document.getElementById('general-voice')?.focus();
        }}
        leaveChannel={channels.canLeave ? { code: channels.selectedCode, leave: channels.leave } : null}
        onManageChannel={ownsChannel ? setAdminSection : undefined}
        textRooms={textRooms}
        selectedChat={selectedChat}
        onSelectTextChat={selectTextChat}
        voiceDock={<VoiceDock call={displayedCall} room={displayedRoom} video={video} screen={screen} presence={presence}
          onPresenceChange={setPreferredPresence} liveKitOpen={liveKitOpen} liveKitConnected={liveKitOccupancy > 0}
          onCloseLiveKit={() => setLiveKitBetaRoom(null)} />}
        header={<AppHeader channel={channel} code={channels.selectedCode} />}
        onReloadMods={mods.reload}
        onOpenMods={mods.openFolder}
        status={
          <StatusBar
            status={p2p.status}
            peers={users.users.filter((u) => u.online && !u.self).length}
            server={{
              port: p2p.port,
              onPortChange: p2p.setPort,
              onStart: p2p.startServer,
              channel,
              onSaveChannel: saveChannel,
              onSetChannelIcon: SetChannelIconFromDialog,
            }}
          />
        }
        panels={{
          channels: (
            <ChannelsPanel
              channels={channels.channels}
              ownCode={channels.personalCode}
              selectedCode={channels.selectedCode}
              connectedCodes={p2p.peers}
              connectingCodes={channels.connectingCodes}
              onSwitch={channels.switchTo}
              onConnect={channels.connectTo}
            />
          ),
          voice: liveKitOpen ? (
            <Suspense fallback={<p role="status">Cargando sala de voz…</p>}>
              <LiveKitBeta key={liveKitBetaRoom} tokenEndpoint={liveKitTokenEndpoint} roomName={liveKitBetaRoom}
                channelCode={betaChannelCode} presenceChannel={activeCode} personal={betaChannelCode === channels.personalCode}
                voiceRoom={selectedRoom} profile={profile} presence={presence}
                audioPrefs={displayedCall}
                simulatedParticipants={voiceParticipants.filter(({ simulated }) => simulated)}
                presenceMembers={users.users} moderation={call.moderation} onVoiceState={setLiveKitVoiceState}
                onClose={() => setLiveKitBetaRoom(null)} onOccupancy={setLiveKitOccupancy} onFriendRequest={requestVoiceFriend} />
            </Suspense>
          ) : (
            <VoicePanel call={displayedCall} room={displayedRoom} profile={profile} participants={voiceParticipants} presence={presence} video={video} screen={screen}
              onFriendRequest={requestVoiceFriend} />
          ),
          users: (onDirect) => <UsersPanel {...memberPanel} users={[...channelMembers, ...simulatedMembers]} onDirect={onDirect} onManage={ownsChannel ? () => setAdminSection('members') : undefined} />,
          nodeInfo: <NodeInfoCard code={channels.personalCode} onCopy={copyId} />,
        }}
        chat={selectedChat && (
          <ChannelChatWorkspace key={`${activeCode}:${selectedChat.id}`} room={selectedChat}
            onCloseChat={() => selectTextChat(null)} messages={localChatId
              ? localHistory?.channel === activeCode && localHistory.id === localChatId ? localHistory.messages : []
              : chat.messages} avatars={users.avatarByName} rolesByName={rolesByName} onChangeMessage={changeOwnMessage}
            onSendAttachment={localChatId ? (canAttachLocal ? sendLocalAttachment : undefined) : chat.sendAttachment}>
            {(attachments) => <ChatInput {...attachments} onSend={localChatId ? sendLocalText : chat.send}
              textDisabled={Boolean(localChatId && !canWriteLocal)}
              placeholder={localChatId && !canWriteLocal ? 'Este chat no admite mensajes de texto' : `Escribe un mensaje en #${selectedChat.name}…`} />}
          </ChannelChatWorkspace>
        )}
      />
      {ownsChannel && (
        <ChannelAdmin
          key={activeCode}
          section={adminSection}
          editItem={adminView?.item}
          membersPanel={<UsersPanel {...memberPanel} full />}
          preview={{ ...adminPreview, text: textRooms }}
          saveTextChats={saveTextChats}
          setPreview={setAdminPreview}
          onSectionChange={setAdminSection}
          code={activeCode}
          invitationCode={channels.personalCode}
          channel={channel}
          users={channelMembers}
          ownerName={profile.username}
          voiceCounts={Object.fromEntries(voiceRooms.map(({ id, count }) => [id || 'voice-general', count]))}
          onSave={saveChannel}
          onPickIcon={SetChannelIconFromDialog}
          onCopyCode={() => copyId(channels.personalCode)}
        />
      )}
      <Toast toast={toast} />
    </>
  );
}

import { useState, useCallback, useEffect, useRef } from 'react';
import { useToast, useMods, useProfile, useP2P, useChat, useVoiceCall, useUsers, useChannel, useChannels } from '../hooks';
import { GetVoiceSpaces, SetChannelIconFromDialog, SetVoiceAvailability, UpdateVoiceSpaces } from '../../wailsjs/go/main/App';
import { EventsOn } from '../../wailsjs/runtime/runtime';
import { Toast } from '../components/atoms';
import {
  AppHeader,
  StatusBar,
  VoicePanel,
  UsersPanel,
  ChannelsPanel,
  NodeInfoCard,
  ConnectionPanel,
  ChatHistory,
  ChatInput,
} from '../components/organisms';
import { MainLayout } from '../components/templates';
import { VoiceDock } from '../components/organisms/VoiceDock';
import { ChannelAdmin } from '../components/organisms/ChannelAdmin';
import { initialAdminPreview } from '../components/organisms/channelAdminPreview';
import { useVideoCall } from '../hooks/useVideoCall';
import { useScreenShare } from '../hooks/useScreenShare';

export default function ChatPage() {
  const { toast, notify } = useToast();
  const mods = useMods();
  const profile = useProfile({ notify });
  const p2p = useP2P({ notify });
  const chat = useChat({ notify });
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
    onSwitch: () => {
      chat.reload();
      users.refresh();
    },
    notify,
    connectedCodes: p2p.peers,
    serverReady: Boolean(p2p.nodeInfo.code),
  });

  const lastVoiceChannel = useRef(channels.selectedCode);
  useEffect(() => {
    if (lastVoiceChannel.current && lastVoiceChannel.current !== channels.selectedCode && voice.active) {
      leaveVoice();
    }
    lastVoiceChannel.current = channels.selectedCode;
  }, [channels.selectedCode, voice.active, leaveVoice]);

  const [preferredPresence, setPreferredPresence] = useState('available');
  const [adminView, setAdminView] = useState(null);
  const [previewsByCode, setPreviewsByCode] = useState({});
  const activeCode = channels.selectedCode;
  const ownsChannel = Boolean(activeCode && (activeCode === 'LOCAL' || activeCode === channels.personalCode));
  const adminSection = adminView?.code === activeCode ? adminView.section : null;
  const setAdminSection = (section) => setAdminView(section ? { code: activeCode, section } : null);
  const [defaultPreview] = useState(initialAdminPreview);
  const adminPreview = previewsByCode[activeCode] ?? defaultPreview;
  const [remoteRooms, setRemoteRooms] = useState(null);
  const [roomSelection, setRoomSelection] = useState(null);
  useEffect(() => {
    if (!ownsChannel) return;
    const rooms = adminPreview.voice.filter((room) => room.quickCreated).map((room) => ({
      id: room.id, name: room.name, icon: room.icon || '♪', limit: room.limit, access: room.access,
      users: room.users.split(',').map((code) => code.trim()).filter(Boolean),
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
  const voiceRooms = [
    { id: '', name: 'Sala general', icon: '♪', limit: 6 },
    ...(ownsChannel ? adminPreview.voice.filter((room) => room.quickCreated) : remoteRooms?.code === activeCode ? remoteRooms.rooms : []),
  ].map((room) => ({
    ...room,
    count: voiceMembers.filter((user) => (user.voiceSpace || '') === room.id).length + Number(call.active && call.roomId === room.id),
  }));
  const selectedRoom = voiceRooms.find((room) => roomSelection?.code === activeCode && room.id === roomSelection.id) ?? voiceRooms[0];
  const activeRoom = voiceRooms.find((room) => room.id === call.roomId) ?? voiceRooms[0];
  const displayedRoom = call.active ? activeRoom : selectedRoom;
  const voiceParticipants = voiceMembers.filter((user) => (user.voiceSpace || '') === call.roomId);
  const displayedCall = {
    ...call,
    join: () => call.join(activeCode, selectedRoom.id),
  };
  const setAdminPreview = (update) => setPreviewsByCode((current) => ({
    ...current,
    [activeCode]: update(current[activeCode] ?? defaultPreview),
  }));
  useEffect(() => {
    setAdminView((view) => view?.code === activeCode && ownsChannel ? view : null);
  }, [activeCode, ownsChannel]);
  const presence = call.automaticPresence === 'busy'
    ? 'busy'
    : preferredPresence === 'available' && call.automaticPresence === 'away'
      ? 'away'
      : preferredPresence;

  const voiceMuted = call.active && call.muted;
  const voiceDeafened = call.active && call.deafened;
  useEffect(() => {
    SetVoiceAvailability(presence, voiceMuted, voiceDeafened).catch(() => notify('No se pudo compartir tu estado de voz', 'error'));
  }, [presence, voiceMuted, voiceDeafened, call.roomId, notify]);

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
        selectedVoiceRoom={displayedRoom.id}
        onSelectVoiceRoom={(room) => {
          setRoomSelection({ code: activeCode, id: room.id });
          if (call.active && call.roomId !== room.id) call.join(activeCode, room.id);
          document.getElementById('general-voice')?.focus();
        }}
        leaveChannel={channels.canLeave ? { code: channels.selectedCode, leave: channels.leave } : null}
        onManageChannel={ownsChannel ? setAdminSection : undefined}
        previewTextRooms={ownsChannel ? adminPreview.text.filter((room) => room.quickCreated) : []}
        voiceDock={
          <VoiceDock call={displayedCall} room={displayedRoom} video={video} screen={screen} presence={presence} onPresenceChange={setPreferredPresence} />
        }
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
              onManage: ownsChannel ? () => setAdminSection('general') : undefined,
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
          voice: (
            <VoicePanel call={displayedCall} room={displayedRoom} profile={profile} participants={voiceParticipants} presence={presence} video={video} screen={screen} />
          ),
          users: <UsersPanel users={users.users} localVoicePresence={call.active ? presence : undefined} />,
          connection: <ConnectionPanel connect={p2p.connect} />,
          nodeInfo: <NodeInfoCard code={channels.personalCode} onCopy={copyId} />,
        }}
        chat={
          <>
            <ChatHistory messages={chat.messages} avatars={users.avatarByName} />
            <ChatInput onSend={chat.send} onSendImage={chat.sendImage} />
          </>
        }
      />
      {ownsChannel && (
        <ChannelAdmin
          key={activeCode}
          section={adminSection}
          preview={adminPreview}
          setPreview={setAdminPreview}
          onSectionChange={setAdminSection}
          code={activeCode}
          invitationCode={channels.personalCode}
          channel={channel}
          users={users.users}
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

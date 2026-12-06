import { useState, useCallback, useEffect, useRef } from 'react';
import { useToast, useMods, useProfile, useP2P, useChat, useVoiceCall, useUsers, useChannel, useChannels } from '../hooks';
import { SetChannelIconFromDialog, SetVoiceAvailability } from '../../wailsjs/go/main/App';
import { Toast } from '../components/atoms';
import {
  AppHeader,
  StatusBar,
  VoicePanel,
  UsersPanel,
  ChannelsPanel,
  SettingsModal,
  NodeInfoCard,
  ConnectionPanel,
  ChatHistory,
  ChatInput,
} from '../components/organisms';
import { MainLayout } from '../components/templates';
import { VoiceDock } from '../components/organisms/VoiceDock';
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
  const voiceParticipants = users.users.filter((user) => !user.self && user.online && user.voiceStatus);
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

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [presence, setPresence] = useState('available');

  const changePresence = (status) => {
    setPresence(status);
    SetVoiceAvailability(status).catch(() => notify('No se pudo compartir tu estado de voz', 'error'));
  };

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
  const handleSaveUsername = useCallback(async () => {
    await profile.save();
    users.refresh();
  }, [profile, users]);

  const handlePickAvatar = useCallback(async () => {
    await profile.pickAvatar();
    users.refresh();
  }, [profile, users]);

  return (
    <>
      <MainLayout
        layout={mods.layout}
        voiceActive={call.active}
        leaveChannel={channels.canLeave ? { code: channels.selectedCode, leave: channels.leave } : null}
        voiceDock={
          <VoiceDock call={call} video={video} screen={screen} presence={presence} onPresenceChange={changePresence} />
        }
        header={<AppHeader channel={channel} code={channels.selectedCode} />}
        onOpenProfile={() => setSettingsOpen(true)}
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
          voice: (
            <VoicePanel call={call} profile={profile} participants={voiceParticipants} presence={presence} video={video} screen={screen} />
          ),
          users: <UsersPanel users={users.users} />,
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
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        username={profile.username}
        onUsernameChange={profile.setUsername}
        onSaveUsername={handleSaveUsername}
        avatar={profile.avatar}
        onPickAvatar={handlePickAvatar}
      />
      <Toast toast={toast} />
    </>
  );
}

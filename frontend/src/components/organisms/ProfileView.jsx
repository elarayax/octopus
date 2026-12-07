import { useState } from 'react';
import { Button, Input } from '../atoms';
import { friendsIcon, messagesIcon } from '../atoms/navigationIcons';
import { PeerAvatar } from './FriendsView';
import { VoicePresenceDot } from './VoiceDock';

const presenceOptions = {
  available: 'Disponible',
  away: 'Ausente',
  busy: 'No molestar',
  invisible: 'Invisible',
};

function profileTag(name) {
  const tag = name.trim().toLowerCase().replace(/\s+/g, '_');
  return tag ? `@${tag}` : '';
}

function ProfileAvatar({ profile }) {
  return (
    <span className="profile-avatar" aria-hidden="true">
      {profile.avatar ? <img src={profile.avatar} alt="" /> : (profile.username || '?').charAt(0).toUpperCase()}
      <VoicePresenceDot status={profile.presence} />
    </span>
  );
}

export function ProfileHeader({ username }) {
  const tag = profileTag(username);
  return (
    <div className="friends-header">
      <div className="profile-heading">
        <h1>Configuración del perfil</h1>
        {tag && <span className="profile-tag">{tag}</span>}
      </div>
      <p>Identidad P2P, nombre visible y estado de presencia</p>
    </div>
  );
}

export function ProfileSidebar({ profile, contacts, onNavigate }) {
  const tag = profileTag(profile.username);
  return (
    <section className="profile-sidebar" aria-labelledby="profile-sidebar-heading">
      <div className="profile-heading">
        <h2 id="profile-sidebar-heading" className="workspace-title">Perfil</h2>
        {tag && <span className="profile-tag">{tag}</span>}
      </div>
      <div className="profile-summary">
        <ProfileAvatar profile={profile} />
        <div>
          <strong>{profile.username || 'Anónimo'}</strong>
          <small>{[presenceOptions[profile.presence], profile.code].filter(Boolean).join(' · ')}</small>
        </div>
      </div>
      <details className="friends-group profile-group" open>
        <summary>
          <svg className="profile-group__icon profile-group__icon--friends" viewBox="-4 -4 32 32" aria-hidden="true"><path d={friendsIcon} /></svg>
          <span>Amigos</span><small>{contacts.length}</small>
        </summary>
        <ul className="profile-contacts">
          {contacts.slice(0, 5).map((contact) => (
            <li key={contact.code}><PeerAvatar user={contact} /><span>{contact.name}</span></li>
          ))}
        </ul>
        <Button variant="ghost" size="sm" onClick={() => onNavigate('friends')}>Ver todos los amigos <span aria-hidden="true">→</span></Button>
      </details>
      <details className="friends-group profile-group" open>
        <summary>
          <svg className="profile-group__icon" viewBox="-4 -4 32 32" aria-hidden="true"><path d={messagesIcon} /></svg>
          <span>Mensajes</span>
        </summary>
        <p className="workspace-hint">Sin mensajes directos.</p>
        <Button variant="ghost" size="sm" onClick={() => onNavigate('direct')}>Ir a Mensajes directos <span aria-hidden="true">→</span></Button>
      </details>
    </section>
  );
}

export function ProfileWorkspace({ profile }) {
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [pickingAvatar, setPickingAvatar] = useState(false);
  const name = draft ?? profile.username;
  const tag = profileTag(name);

  const saveName = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      if (await profile.onSave(name)) setDraft(null);
    } finally {
      setSaving(false);
    }
  };

  const changeAvatar = async () => {
    setPickingAvatar(true);
    try {
      await profile.onPickAvatar();
    } finally {
      setPickingAvatar(false);
    }
  };

  return (
    <main className="friends-workspace" aria-label="Configuración del perfil">
      <form className="profile-card" onSubmit={saveName}>
        <div className="profile-summary">
          <button type="button" className="profile-avatar-button" aria-label="Cambiar foto de perfil" title="Cambiar foto de perfil" disabled={pickingAvatar} onClick={changeAvatar}>
            <ProfileAvatar profile={profile} />
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m4 16-1 5 5-1L21 7l-4-4Z M14 6l4 4" /></svg>
          </button>
          <div>
            <strong>{profile.username || 'Anónimo'}</strong>
            <small>{profile.code ? `ID P2P · ${profile.code}` : 'Perfil local'}</small>
          </div>
        </div>
        <div className="profile-fields">
          <label className="workspace-label">Nombre de usuario<Input value={name} onChange={(event) => setDraft(event.target.value)} disabled={saving} required /></label>
          <label className="workspace-label">Etiqueta<Input value={tag} readOnly /></label>
        </div>
        <fieldset className="profile-presence">
          <legend className="workspace-label">Estado de presencia</legend>
          <div>
            {Object.entries(presenceOptions).map(([value, label]) => (
              <Button key={value} variant="secondary" size="sm" aria-pressed={profile.presence === value} onClick={() => profile.onPresenceChange(value)}>{label}</Button>
            ))}
          </div>
        </fieldset>
        <Button type="submit" variant="success" size="sm" className="profile-save" disabled={saving || !name.trim() || name.trim() === profile.username}>Guardar cambios</Button>
      </form>
    </main>
  );
}

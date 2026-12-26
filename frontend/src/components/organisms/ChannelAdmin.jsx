import { useEffect, useRef, useState } from 'react';
import { Button, Input } from '../atoms';

import { AdminAccess, AdminCollection, ChannelIdentityEditor } from './ChannelAdminEditors';
import { CreateVoiceRoom } from './CreateVoiceRoom';
import { newPreviewItem, textPresets } from './channelAdminPreview';
import { CreateChannelInvitation, GetChannelAdminActivity, ListChannelInvitations, RevokeChannelInvitation, ListChannelMembers, SetChannelMemberAccess } from '../../../wailsjs/go/main/App';


const sections = {
  general: 'Información general',
  voice: 'Salas de voz',
  text: 'Canales de texto',
  roles: 'Roles y permisos',
  members: 'Miembros',
  invitations: 'Invitaciones',
  privacy: 'Privacidad',
  activity: 'Registro de actividad',
};
const memberSections = ['general', 'voice', 'text'];

function InvitationsEditor({ code, invites, editable, onCopyCode, onCreate, onRevoke }) {
  return (
    <div className="channel-admin__stack">
      <div className="channel-admin__row">
        <div><strong>Código de acceso</strong><small>{code}</small></div>
        {editable && <Button variant="secondary" size="sm" onClick={onCopyCode}>Copiar código</Button>}
      </div>
      <p className="workspace-hint">Las invitaciones pertenecen a este canal.</p>
      {editable && (
        <form className="channel-admin__form" onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          void onCreate(Number(fields.get('duration')), Number(fields.get('uses')), fields.get('role'));
        }}>
          <label>Duración (horas)<Input name="duration" type="number" defaultValue="24" min="1" max="168" required /></label>
          <label>Usos máximos<Input name="uses" type="number" defaultValue="5" min="1" max="100" required /></label>
          <label>Rol<select name="role" className="select"><option value="member">Miembro</option><option value="guest">Invitado</option></select></label>
          <Button variant="secondary" type="submit">Generar invitación</Button>
        </form>
      )}
      {invites.length ? (
        <ul className="channel-admin__list">{invites.map((invite) => (
          <li className="channel-admin__row" key={invite.id}>
            <div><strong>{invite.id}</strong><small>{new Date(invite.expires * 1000).toLocaleString()} · {invite.uses}/{invite.maximum} usos {invite.revoked ? '· Revocada' : ''}</small></div>
            {editable && !invite.revoked && <><Button variant="ghost" size="sm" onClick={() => navigator.clipboard.writeText(invite.id)}>Copiar</Button><Button variant="ghost" size="sm" onClick={() => onRevoke(invite.id)}>Revocar</Button></>}
          </li>
        ))}</ul>
      ) : <p className="workspace-hint">Sin invitaciones.</p>}
    </div>
  );
}

function PrivacyEditor({ privacy, editable, onChange }) {
  return (
    <fieldset className="channel-admin__form channel-admin__fieldset" disabled={!editable}>
      <label>Acceso al canal <AdminAccess channel value={privacy.access} onChange={(access) => onChange({ ...privacy, access }, `Cambió el acceso a ${access.toLowerCase()}`)} /></label>
      <label className="channel-admin__check"><input type="checkbox" checked={privacy.guests} onChange={(event) => onChange({ ...privacy, guests: event.target.checked }, 'Cambió el acceso de invitados')} />Permitir invitados</label>
      <label className="channel-admin__check"><input type="checkbox" checked={privacy.approval} onChange={(event) => onChange({ ...privacy, approval: event.target.checked }, 'Cambió la aprobación de nuevos miembros')} />Requerir aprobación para unirse</label>
    </fieldset>
  );
}

function CreateTextChannel({ onClose, onCreate }) {
  const dialog = useRef(null);
  const [name, setName] = useState('');
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    element.querySelector('input').focus();
    return () => element.close();
  }, []);

  return (
    <dialog ref={dialog} className="channel-admin create-voice create-voice--text" aria-labelledby="create-text-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className="channel-admin__header">
        <div><h2 id="create-text-title">Nuevo canal de texto</h2><p>Guardado en este equipo</p></div>
        <Button size="sm" variant="ghost" aria-label="Cerrar" onClick={onClose}>✕</Button>
      </header>
      <form className="create-voice__form" onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        const fields = new FormData(event.currentTarget);
        const type = fields.get('type');
        onCreate({
          ...newPreviewItem('text'),
          name: name.trim(),
          type,
          permissions: textPresets[type],
          access: type === 'Privado' ? 'Privado' : 'Público',
          quickCreated: true,
        });
      }}>
        <div className="create-voice__body">
          <div className="create-voice__fields">
            <label>Nombre<Input name="name" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label>Tipo de chat<select className="select" name="type">{Object.keys(textPresets).map((type) => <option key={type}>{type}</option>)}</select></label>
          </div>
        </div>
        <footer className="create-voice__footer">
          <div className="channel-admin__actions">
            <Button variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button variant="success" type="submit" disabled={!name.trim()}>Crear canal de texto</Button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}

export function ChannelAdmin({ section, editItem, membersPanel, onSectionChange, code, invitationCode, channel, users, ownerName, voiceCounts, onSave, onPickIcon, onCopyCode, preview, setPreview, saveTextChats }) {
  const dialog = useRef(null);
  const [viewAs, setViewAs] = useState('owner');
  const [invites, setInvites] = useState([]);
  const [activity, setActivity] = useState([]);
  const [adminError, setAdminError] = useState('');
  const [admitted, setAdmitted] = useState([]);
  const refreshRecords = async () => {
    try {
      const [i, a] = await Promise.all([ListChannelInvitations(code), GetChannelAdminActivity(code)]);
      setInvites(i ?? []); setActivity(a ?? []); setAdminError('');
    } catch (error) { setAdminError(String(error)); }
  };
  useEffect(() => { if (section === 'invitations' || section === 'activity') void refreshRecords(); }, [section, code]);
  const refreshMembers = async () => {
    try { setAdmitted(await ListChannelMembers(code) ?? []); } catch (error) { setAdminError(String(error)); }
  };
  useEffect(() => { if (section === 'members') void refreshMembers(); }, [section, code]);
  const creatingVoice = section === 'voice-create';
  const creatingText = section === 'text-create';
  const open = Boolean(section) && !creatingVoice && !creatingText;
  const editable = viewAs === 'owner';
  const owner = { code, name: ownerName || 'Tú', online: true, self: true, avatar: users.find((user) => user.self)?.avatar };

  useEffect(() => {
    const element = dialog.current;
    if (open && !element.open) element.showModal();
    else if (!open && element.open) {
      element.close();
      setViewAs('owner');
    }
  }, [open]);

  const update = async (key, value, action) => {
    const items = typeof value === 'function' && key === 'text' ? value(preview.text) : value;
    if (key === 'text' && !(await saveTextChats(items))) return false;
    return await setPreview((current) => ({ ...current, [key]: typeof items === 'function' ? items(current[key]) : items }), action);
  };

  const voiceMembers = users.filter((user) => !user.self && user.code);
  let content;
  if (section === 'general') {
    content = (
      <div className="channel-admin__stack">
        {editable ? <ChannelIdentityEditor channel={channel} code={code} onSave={onSave} onPickIcon={onPickIcon} /> : (
          <p>{channel.nombre} · {code}</p>
        )}
        <div className="channel-admin__row"><div><strong>Acceso del canal</strong><small>{preview.privacy.access} · Simulado</small></div>
          {editable && <Button size="sm" variant="ghost" onClick={() => onSectionChange('privacy')}>Ver privacidad</Button>}
        </div>
        {editable && (
          <div className="channel-admin__stack">
            <h3>Acciones críticas</h3>
            <div className="channel-admin__actions">
              <Button variant="secondary" disabled>Transferir propiedad</Button>
              <Button variant="danger" disabled>Eliminar canal principal</Button>
            </div>
            <p className="workspace-hint">Pendientes de implementación.</p>
          </div>
        )}
      </div>
    );
  } else if (section === 'voice' || section === 'text' || section === 'roles') {
    content = <AdminCollection key={`${section}-${viewAs}`} kind={section} editItem={editable ? editItem : undefined} items={preview[section]} roles={preview.roles} members={voiceMembers} voiceCounts={voiceCounts} editable={editable} onChange={(items, action) => update(section, items, action)} />;
  } else if (section === 'members') {
    content = editable ? <div className="channel-admin__stack">
      <h3>Miembros admitidos</h3>
      {admitted.map((member) => <div className="channel-admin__row" key={member.code}>
        <div><strong>{member.code}</strong><small>{member.role} · {member.status}</small></div>
        <Button size="sm" variant="ghost" onClick={async () => { try {
          await SetChannelMemberAccess(code, member.code, member.status === 'active' ? 'blocked' : 'active'); await refreshMembers();
        } catch (error) { setAdminError(String(error)); } }}>{member.status === 'active' ? 'Restringir' : 'Restaurar'}</Button>
        {member.status === 'active' && <Button size="sm" variant="danger" onClick={async () => { try {
          await SetChannelMemberAccess(code, member.code, 'removed'); await refreshMembers();
        } catch (error) { setAdminError(String(error)); } }}>Retirar</Button>}
      </div>)}
      {membersPanel}
    </div> : null;
  } else if (section === 'invitations') {
    content = <InvitationsEditor code={invitationCode} invites={invites} editable={editable} onCopyCode={onCopyCode}
      onCreate={async (hours, uses, role) => { try {
        if (!await setPreview((current) => current, 'Inicializó administración')) return;
        await CreateChannelInvitation(code, role, hours, uses); await refreshRecords();
      } catch (error) { setAdminError(String(error)); } }}
      onRevoke={async (id) => { try { await RevokeChannelInvitation(code, id); await refreshRecords(); } catch (error) { setAdminError(String(error)); } }} />;
  } else if (section === 'privacy') {
    content = <PrivacyEditor privacy={preview.privacy} editable={editable} onChange={(value, action) => update('privacy', value, action)} />;
  } else if (section === 'activity') {
    content = activity.length ? (
      <ul className="channel-admin__list">{activity.map((entry) => (
        <li className="channel-admin__row" key={entry.id}><div><strong>{entry.action}</strong><small>{entry.actor} · {entry.time}</small></div></li>
      ))}</ul>
    ) : <p className="workspace-hint">Sin actividad de prueba.</p>;
  }

  return (
    <>
    {creatingVoice && <CreateVoiceRoom members={voiceMembers} onClose={() => onSectionChange(null)} onCreate={async (room) => {
      if (await update('voice', (rooms) => [...rooms, room], `Creó sala de voz: ${room.name}`)) onSectionChange(null);
    }} />}
    {creatingText && <CreateTextChannel onClose={() => onSectionChange(null)} onCreate={async (room) => {
      if (await update('text', (rooms) => [...rooms, room], `Creó canal de texto: ${room.name}`)) onSectionChange(null);
    }} />}
    <dialog ref={dialog} className="channel-admin" aria-labelledby="channel-admin-title" onCancel={(event) => {
      event.preventDefault();
      onSectionChange(null);
    }}>
      {open && (
        <>
          <header className="channel-admin__header">
            <div><h2 id="channel-admin-title">Administración del canal</h2><p>{channel.nombre} · {code}</p></div>
            <Button variant="ghost" size="sm" aria-label="Cerrar administración" onClick={() => onSectionChange(null)}>✕</Button>
          </header>
          <div className="channel-admin__body">
            <nav className="settings-choice-list" aria-label="Configuración del canal">
              <label>Vista de rol<select className="select" value={viewAs} onChange={(event) => {
                const role = event.target.value;
                setViewAs(role);
                if (role === 'member' && !memberSections.includes(section)) onSectionChange('general');
              }}>
                <option value="owner">Propietario</option><option value="member">Miembro (vista previa)</option>
              </select></label>
              {Object.entries(sections).filter(([id]) => editable || memberSections.includes(id)).map(([id, label]) => (
                <Button key={id} variant="ghost" size="sm" aria-current={section === id ? 'page' : undefined} onClick={() => onSectionChange(id)}>{label}</Button>
              ))}
            </nav>
            <section className="channel-admin__content">
              <h2>{sections[section]}</h2>
              <p className="channel-admin__notice">
                {section === 'general' && editable
                  ? 'El nombre, la descripción y la imagen se guardan en tu canal personal.'
                  : section === 'voice'
                    ? 'Los canales de voz que crees se publican durante la sesión.'
                    : 'Vista de prueba. Los cambios simulados duran esta sesión y no afectan las conexiones.'}
                {!editable && ' Estás viendo el panel en modo de solo lectura.'}
              </p>
              {content}
              {adminError && <p role="alert">{adminError}</p>}
            </section>
          </div>
        </>
      )}
    </dialog>
    </>
  );
}

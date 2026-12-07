import { useEffect, useRef, useState } from 'react';
import { Button, Input } from '../atoms';
import { AnchoredPopover } from '../atoms/AnchoredPopover';
import { AdminAccess, AdminCollection, ChannelIdentityEditor } from './ChannelAdminEditors';
import { CreateVoiceRoom } from './CreateVoiceRoom';
import { newPreviewItem, textPresets } from './channelAdminPreview';
import { PeerAvatar } from './FriendsView';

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

const exampleMembers = [
  { code: 'demo-tammy', name: 'Tammy', online: true, example: true },
  { code: 'demo-byduin', name: 'Byduin', online: false, example: true },
];

function MembersEditor({ users, roles, assignments, editable, onAssign }) {
  return (
    <ul className="channel-admin__list">
      {users.map((user) => {
        const fallbackRole = user.example ? (user.online ? 'admin' : 'moderator') : 'member';
        const roleId = user.self ? 'owner' : (assignments[user.code] ?? fallbackRole);
        const role = roles.find(({ id }) => id === roleId) ?? roles.find(({ id }) => id === 'member');
        return (
          <li className="channel-admin__row" key={user.code}>
            <div className="channel-admin__member">
              <PeerAvatar user={user} />
              <div><strong>{user.name}</strong><small style={{ color: role.color }}>{role.name}{user.example ? ' · Ejemplo' : ''}</small></div>
            </div>
            {editable && !user.self && (
              <AnchoredPopover label={`Administrar a ${user.name}`} trigger="⋮">
                {(close) => <>
                <label>Asignar rol
                  <select className="select" value={role.id} onChange={(event) => { onAssign(user, event.target.value); close(); }}>
                    {roles.filter(({ id }) => id !== 'owner').map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                  </select>
                </label>
                <Button size="sm" variant="ghost" disabled={role.id === 'member'} onClick={() => { onAssign(user, 'member'); close(); }}>Retirar rol</Button>
                </>}
              </AnchoredPopover>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function InvitationsEditor({ code, invites, editable, onCopyCode, onChange }) {
  return (
    <div className="channel-admin__stack">
      <div className="channel-admin__row">
        <div><strong>Código de acceso</strong><small>{code}</small></div>
        {editable && <Button variant="secondary" size="sm" onClick={onCopyCode}>Copiar código</Button>}
      </div>
      <p className="workspace-hint">Las invitaciones de ejemplo sirven para probar duración, usos y revocación. No permiten conectarse.</p>
      {editable && (
        <form className="channel-admin__form" onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const id = `DEMO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
          onChange([...invites, { id, hours: fields.get('duration'), uses: fields.get('uses') }], `Generó invitación ${id}`);
        }}>
          <label>Duración (horas)<Input name="duration" type="number" defaultValue="24" min="1" max="168" required /></label>
          <label>Usos máximos<Input name="uses" type="number" defaultValue="5" min="1" max="100" required /></label>
          <Button variant="secondary" type="submit">Generar invitación de prueba</Button>
        </form>
      )}
      {invites.length ? (
        <ul className="channel-admin__list">{invites.map((invite) => (
          <li className="channel-admin__row" key={invite.id}>
            <div><strong>{invite.id}</strong><small>{invite.hours} h · {invite.uses} usos</small></div>
            {editable && <Button variant="ghost" size="sm" onClick={() => onChange(invites.filter(({ id }) => id !== invite.id), `Revocó invitación ${invite.id}`)}>Revocar</Button>}
          </li>
        ))}</ul>
      ) : <p className="workspace-hint">Sin invitaciones de prueba.</p>}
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
        <div><h2 id="create-text-title">Nuevo canal de texto</h2><p>Vista de prueba del canal personal</p></div>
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
          description: fields.get('description').trim(),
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
          <label>Descripción<textarea name="description" className="input" rows="2" maxLength={300} /></label>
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

export function ChannelAdmin({ section, onSectionChange, code, invitationCode, channel, users, ownerName, voiceCounts, onSave, onPickIcon, onCopyCode, preview, setPreview }) {
  const dialog = useRef(null);
  const [viewAs, setViewAs] = useState('owner');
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

  const update = (key, value, action) => {
    const entry = { id: crypto.randomUUID(), actor: owner.name, action, time: new Date().toLocaleString() };
    setPreview((current) => ({ ...current, [key]: typeof value === 'function' ? value(current[key]) : value, activity: [entry, ...current.activity] }));
  };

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
    content = <AdminCollection key={`${section}-${viewAs}`} kind={section} items={preview[section]} roles={preview.roles} voiceCounts={voiceCounts} editable={editable} onChange={(items, action) => update(section, items, action)} />;
  } else if (section === 'members') {
    const peers = users.filter((user) => !user.self && user.code);
    content = <MembersEditor users={[owner, ...(peers.length ? peers : exampleMembers)]} roles={preview.roles} assignments={preview.assignments} editable={editable} onAssign={(user, roleId) => {
      update('assignments', { ...preview.assignments, [user.code]: roleId }, `Asignó ${preview.roles.find(({ id }) => id === roleId).name} a ${user.name}`);
    }} />;
  } else if (section === 'invitations') {
    content = <InvitationsEditor code={invitationCode} invites={preview.invites} editable={editable} onCopyCode={onCopyCode} onChange={(items, action) => update('invites', items, action)} />;
  } else if (section === 'privacy') {
    content = <PrivacyEditor privacy={preview.privacy} editable={editable} onChange={(value, action) => update('privacy', value, action)} />;
  } else if (section === 'activity') {
    content = preview.activity.length ? (
      <ul className="channel-admin__list">{preview.activity.map((entry) => (
        <li className="channel-admin__row" key={entry.id}><div><strong>{entry.action}</strong><small>{entry.actor} · {entry.time}</small></div></li>
      ))}</ul>
    ) : <p className="workspace-hint">Sin actividad de prueba.</p>;
  }

  return (
    <>
    {creatingVoice && <CreateVoiceRoom members={users.filter((user) => !user.self && user.code)} onClose={() => onSectionChange(null)} onCreate={(room) => {
      update('voice', (rooms) => [...rooms, room], `Creó sala de voz: ${room.name}`);
      onSectionChange(null);
    }} />}
    {creatingText && <CreateTextChannel onClose={() => onSectionChange(null)} onCreate={(room) => {
      update('text', (rooms) => [...rooms, room], `Creó canal de texto: ${room.name}`);
      onSectionChange(null);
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
            <nav aria-label="Configuración del canal">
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
                    ? 'Las salas nuevas se publican durante la sesión. Las salas de ejemplo sirven para probar el panel.'
                    : 'Vista de prueba. Los cambios simulados duran esta sesión y no afectan las conexiones.'}
                {!editable && ' Estás viendo el panel en modo de solo lectura.'}
              </p>
              {content}
            </section>
          </div>
        </>
      )}
    </dialog>
    </>
  );
}

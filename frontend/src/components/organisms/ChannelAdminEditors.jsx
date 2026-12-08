import { useState } from 'react';
import { Button, Input } from '../atoms';
import { AnchoredPopover } from '../atoms/AnchoredPopover';
import { accessModes, maxVoiceParticipants, newPreviewItem, permissionGroups, textPresets } from './channelAdminPreview';

export function AdminAccess({ value, onChange, channel = false }) {
  return (
    <select className="select" value={value} onChange={(event) => onChange(event.target.value)}>
      {(channel ? accessModes.slice(0, 2) : accessModes).map((mode) => <option key={mode}>{mode}</option>)}
    </select>
  );
}

function Permissions({ groups, selected, onChange }) {
  return Object.entries(groups).map(([label, permissions]) => (
    <details className="channel-admin__permissions" key={label} open={Object.keys(groups).length === 1}>
      <summary>{label} <small>{permissions.filter((item) => selected.includes(item)).length}/{permissions.length}</small></summary>
      <div>
        {permissions.map((permission) => (
          <label className="channel-admin__check" key={permission}>
            <input
              type="checkbox"
              checked={selected.includes(permission)}
              onChange={(event) => onChange(event.target.checked ? [...selected, permission] : selected.filter((item) => item !== permission))}
            />
            {permission}
          </label>
        ))}
      </div>
    </details>
  ));
}

export function ChannelIdentityEditor({ channel, code, onSave, onPickIcon }) {
  const [draft, setDraft] = useState(channel);
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const patch = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const icon = draft.icono || '';

  return (
    <form className="channel-admin__form" onSubmit={async (event) => {
      event.preventDefault();
      setBusy(true);
      try {
        const result = await onSave(draft.nombre.trim(), draft.subtitulo, icon);
        setFeedback(result ? 'Información del canal guardada.' : 'No se pudo guardar la información.');
      } catch {
        setFeedback('No se pudo guardar la información.');
      } finally {
        setBusy(false);
      }
    }}>
      <label>Nombre<Input value={draft.nombre} onChange={(event) => patch('nombre', event.target.value)} required /></label>
      <label>Descripción<Input value={draft.subtitulo} onChange={(event) => patch('subtitulo', event.target.value)} /></label>
      <label>Identificador del canal<Input value={code} readOnly /></label>
      <div className="channel-admin__icon">
        {icon.startsWith('data:image') ? <img src={icon} alt="Ícono del canal" /> : (
          <label>Ícono<Input value={icon} maxLength={4} onChange={(event) => patch('icono', event.target.value)} /></label>
        )}
        <Button variant="secondary" size="sm" disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            const image = await onPickIcon();
            if (image?.startsWith('data:image')) patch('icono', image);
            else if (image) setFeedback(image);
          } catch {
            setFeedback('No se pudo seleccionar la imagen.');
          } finally {
            setBusy(false);
          }
        }}>Cambiar imagen</Button>
      </div>
      <div className="channel-admin__actions">
        <Button variant="success" type="submit" disabled={busy || !draft.nombre.trim()}>Guardar cambios</Button>
        <span role="status">{feedback}</span>
      </div>
    </form>
  );
}

const itemNames = { voice: 'sala de voz', text: 'canal de texto', roles: 'rol' };

export function AdminCollection({ kind, items, roles, voiceCounts, editable, onChange, editItem }) {
  const [draft, setDraft] = useState(() => items.find(({ id }) => id === editItem) ?? null);
  const [removing, setRemoving] = useState(null);
  const [overrideRole, setOverrideRole] = useState('');
  const itemName = itemNames[kind];
  const isRole = kind === 'roles';
  const isVoice = kind === 'voice';
  const editsGeneralChat = draft?.id === 'text-general';
  const groups = isRole ? permissionGroups : isVoice ? { Voz: permissionGroups.Voz } : { Texto: permissionGroups.Texto };
  const patch = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  const allowedItems = editable || isRole ? items : items.filter((item) => item.access !== 'Oculto');

  const move = (index, direction) => {
    const next = [...items];
    const target = index + direction;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next, `Reordenó ${itemName}: ${next[target].name}`);
  };

  return (
    <div className="channel-admin__stack">
      {editable && <Button size="sm" variant="secondary" onClick={() => { setOverrideRole(''); setDraft(newPreviewItem(kind)); }}>+ Crear {itemName}</Button>}
      {allowedItems.length === 0 && <p className="workspace-hint">No hay elementos disponibles.</p>}
      <ul className="channel-admin__list">
        {allowedItems.map((item, index) => (
          <li key={item.id}>
            <div className="channel-admin__row">
              <div>
                <strong style={isRole ? { color: item.color } : undefined}>{!isRole && (item.access === 'Privado' || item.access === 'Oculto') && <span aria-label="Acceso restringido">🔒 </span>}{item.name}</strong>
                <small>{isRole ? `Posición ${index + 1}` : isVoice ? `${voiceCounts[item.id] ?? 0}/${item.limit} usuarios · ${item.access}` : `${item.type} · ${item.access}`}</small>
              </div>
              {editable && (isRole ? item.id !== 'owner' : item.quickCreated || item.id === 'text-general') && (
                <AnchoredPopover label={`Acciones para ${item.name}`} trigger="⋮">
                  {(close) => <>
                    <Button size="sm" variant="ghost" onClick={() => { close(); setOverrideRole(''); setDraft({ ...item }); }}>Editar</Button>
                    <Button size="sm" variant="ghost" disabled={index === 0 || (isRole && index === 1)} onClick={() => { close(); move(index, -1); }}>Subir</Button>
                    <Button size="sm" variant="ghost" disabled={index === items.length - 1} onClick={() => { close(); move(index, 1); }}>Bajar</Button>
                    {item.id !== 'member' && item.id !== 'text-general' && <Button className="anchored-popover__destructive" size="sm" variant="ghost" disabled={isVoice && voiceCounts[item.id] > 0} onClick={() => { close(); setRemoving(item); }}>Eliminar</Button>}
                  </>}
                </AnchoredPopover>
              )}
            </div>
            {removing?.id === item.id && (
              <div className="channel-admin__confirm">
                ¿Eliminar «{item.name}»?
                <Button size="sm" variant="secondary" onClick={() => setRemoving(null)}>No</Button>
                <Button size="sm" variant="danger" onClick={() => {
                  onChange(items.filter(({ id }) => id !== item.id), `Eliminó ${itemName}: ${item.name}`);
                  if (draft?.id === item.id) setDraft(null);
                  setRemoving(null);
                }}>Sí</Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editable && draft && (
        <form className="channel-admin__form channel-admin__editor" onSubmit={async (event) => {
          event.preventDefault();
          if (!draft.name.trim()) return;
          const exists = items.some(({ id }) => id === draft.id);
          const item = { ...draft, name: draft.name.trim(), ...(!exists && !isRole ? { quickCreated: true } : {}) };
          const saved = await onChange(exists ? items.map((current) => current.id === item.id ? item : current) : [...items, item], `${exists ? 'Editó' : 'Creó'} ${itemName}: ${item.name}`);
          if (saved !== false) setDraft(null);
        }}>
          <label>Nombre<Input autoFocus={Boolean(editItem)} value={draft.name} onChange={(event) => patch('name', event.target.value)} required /></label>
          <label>Descripción<Input value={draft.description} onChange={(event) => patch('description', event.target.value)} /></label>
          {!editsGeneralChat && (isRole ? (
            <label>Color <input type="color" value={draft.color} onChange={(event) => patch('color', event.target.value)} /><strong style={{ color: draft.color }}>Usuario · {draft.name || 'Rol'}</strong></label>
          ) : (
            <>
              {isVoice ? (
                <label>Capacidad<Input type="number" min="1" max={maxVoiceParticipants} value={draft.limit} onChange={(event) => patch('limit', Number(event.target.value))} required /></label>
              ) : (
                <label>Tipo de chat<select className="select" value={draft.type} onChange={(event) => {
                  const type = event.target.value;
                  setDraft((current) => ({ ...current, type, permissions: textPresets[type], access: type === 'Privado' ? 'Privado' : current.access }));
                }}>{Object.keys(textPresets).map((type) => <option key={type}>{type}</option>)}</select></label>
              )}
              <label>Visibilidad y acceso <AdminAccess value={draft.access} onChange={(value) => patch('access', value)} /></label>
              <label>IDs autorizados <Input value={draft.users} onChange={(event) => patch('users', event.target.value)} placeholder="Separados por comas" /></label>
              <fieldset className="channel-admin__fieldset">
                <legend>Roles autorizados</legend>
                {roles.filter(({ id }) => id !== 'owner').map((role) => (
                  <label className="channel-admin__check" key={role.id}><input type="checkbox" checked={draft.roles.includes(role.id)} onChange={(event) => patch('roles', event.target.checked ? [...draft.roles, role.id] : draft.roles.filter((id) => id !== role.id))} />{role.name}</label>
                ))}
              </fieldset>
              <label>Permisos del espacio<select className="select" value={overrideRole} onChange={(event) => setOverrideRole(event.target.value)}>
                <option value="">Por defecto</option>
                {roles.filter(({ id }) => id !== 'owner').map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
              </select></label>
            </>
          ))}
          {!editsGeneralChat && <Permissions groups={groups} selected={draft.overrides?.[overrideRole] ?? draft.permissions} onChange={(permissions) => {
            if (overrideRole) patch('overrides', { ...draft.overrides, [overrideRole]: permissions });
            else patch('permissions', permissions);
          }} />}
          <div className="channel-admin__actions">
            <Button variant="secondary" onClick={() => setDraft(null)}>Cancelar</Button>
            <Button variant="success" type="submit">{isVoice ? 'Guardar canal de voz' : 'Guardar'}</Button>
          </div>
        </form>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Button, Input } from '../atoms';
import { AnchoredPopover } from '../atoms/AnchoredPopover';
import { voiceVisibilityIcons } from '../atoms/navigationIcons';
import { accessModes, maxVoiceParticipants, newPreviewItem, permissionGroups } from './channelAdminPreview';
import { PeerAvatar } from './FriendsView';

const visibilityDescriptions = [
  'Visible y accesible para los miembros del canal.',
  'Requiere invitación o autorización explícita.',
  'Aparece en la lista, pero requiere autorización para entrar.',
  'Solo aparece para los miembros autorizados.',
];
const icons = [['♪', 'Nota musical'], ['🎧', 'Auriculares'], ['🎮', 'Juegos'], ['💬', 'Conversación'], ['🎙️', 'Micrófono'], ['🎵', 'Música'], ['📻', 'Radio'], ['🎬', 'Cine'], ['☕', 'Café'], ['⭐', 'Estrella'], ['🚀', 'Cohete'], ['🐙', 'Pulpo']];
const communicationDescriptions = [
  'Permitir entrar a la sala de voz.',
  'Permitir hablar con el micrófono.',
  'Permitir la activación por voz.',
  'Permitir mostrar la pantalla durante la llamada.',
  'Permitir participar a usuarios invitados.',
];
const dragType = 'application/x-octopus-member';

export function CreateVoiceRoom({ members, onClose, onCreate }) {
  const dialog = useRef(null);
  const nameField = useRef(null);
  const [step, setStep] = useState('general');
  const [draft, setDraft] = useState(() => ({ ...newPreviewItem('voice'), icon: '♪' }));
  const [allowed, setAllowed] = useState([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const publicAccess = draft.access === 'Público';
  const patch = (key, value) => setDraft((current) => ({ ...current, [key]: value }));

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    nameField.current?.focus();
    return () => element.close();
  }, []);

  const selectMember = (code, authorize) => {
    if (!members.some((member) => member.code === code)) return;
    setAllowed((current) => authorize ? [...new Set([...current, code])] : current.filter((id) => id !== code));
  };

  const submit = (event) => {
    event.preventDefault();
    const limit = Number(draft.limit);
    if (!draft.name.trim() || !Number.isInteger(limit) || limit < 1 || limit > maxVoiceParticipants) {
      setError(draft.name.trim() ? `Indica un máximo de 1 a ${maxVoiceParticipants} participantes.` : 'Escribe el nombre de la sala.');
      setStep('general');
      requestAnimationFrame(() => {
        if (!draft.name.trim()) nameField.current?.focus();
        else dialog.current?.querySelector('#voice-room-limit')?.focus();
      });
      return;
    }
    onCreate({
      ...draft,
      name: draft.name.trim(),
      description: draft.description.trim(),
      limit,
      users: publicAccess ? '' : members.filter(({ code }) => allowed.includes(code)).map(({ code }) => code).join(', '),
      quickCreated: true,
    });
  };

  const term = search.trim().toLocaleLowerCase();
  const renderMembers = (authorized) => {
    const rows = members.filter(({ code, name }) =>
      allowed.includes(code) === authorized && (authorized || [name, code].some((text) => text.toLocaleLowerCase().includes(term)))
    );
    return (
      <div className="create-voice__members-column"
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes(dragType)) event.preventDefault();
        }}
        onDrop={(event) => {
          event.preventDefault();
          selectMember(event.dataTransfer.getData(dragType), authorized);
        }}>
        <h3>{authorized ? `Con acceso (${rows.length})` : 'Miembros del canal'}</h3>
        <ul>
          {rows.map((member) => (
            <li key={member.code} draggable onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData(dragType, member.code);
            }}>
              <PeerAvatar user={member} />
              <span><strong>{member.name}</strong><small>{member.role?.name ?? 'Miembro'} · {member.code}</small></span>
              <Button variant="ghost" size="sm" aria-label={`${authorized ? 'Retirar acceso a' : 'Dar acceso a'} ${member.name}`} onClick={() => selectMember(member.code, !authorized)}>
                {authorized ? '−' : '+'}
              </Button>
            </li>
          ))}
        </ul>
        {!rows.length && <p className="workspace-hint">{authorized ? 'Arrastra aquí o usa +.' : term ? 'Sin coincidencias.' : 'No hay miembros disponibles.'}</p>}
      </div>
    );
  };

  return (
    <dialog ref={dialog} className="channel-admin create-voice create-voice--room" aria-labelledby="create-voice-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className="channel-admin__header">
        <div>
          <h2 id="create-voice-title">Nueva sala de voz</h2>
          <p>Configura la información general, el acceso, la visibilidad y los permisos de comunicación</p>
        </div>
        <Button size="sm" variant="ghost" aria-label="Cerrar" onClick={onClose}>✕</Button>
      </header>
      <form className="create-voice__form" noValidate onSubmit={submit}>
        <div className="create-voice__scroll">
          <nav className="create-voice__steps" aria-label="Configuración de la sala">
            <Button variant="ghost" size="sm" aria-pressed={step === 'general'} onClick={() => setStep('general')}>General</Button>
            <Button variant="ghost" size="sm" aria-pressed={step === 'access'} onClick={() => setStep('access')}>Acceso y visibilidad</Button>
            <Button variant="ghost" size="sm" aria-pressed={step === 'communication'} onClick={() => setStep('communication')}>Comunicación</Button>
          </nav>
          <div className="create-voice__body">
            <section className="channel-admin__stack" hidden={step !== 'general'}>
              <label>Nombre de la sala<Input ref={nameField} value={draft.name} maxLength={80} required onChange={(event) => patch('name', event.target.value)} /></label>
              <label>Descripción<textarea className="input" rows="2" maxLength={300} value={draft.description} onChange={(event) => patch('description', event.target.value)} /></label>
              <div className="create-voice__fields">
                <label>Máximo de participantes<select id="voice-room-limit" className="select" value={draft.limit} onChange={(event) => patch('limit', Number(event.target.value))}>
                  {Array.from({ length: maxVoiceParticipants }, (_, index) => index + 1).map((value) => <option key={value}>{value}</option>)}
                </select></label>
                <div className="create-voice__icon-field">
                  <span>Icono de la sala</span>
                  <AnchoredPopover label="Elegir icono de la sala" triggerClassName="create-voice__icon-trigger" className="create-voice__icon-picker" trigger={
                    <><span aria-hidden="true">{draft.icon}</span><span>{icons.find(([icon]) => icon === draft.icon)?.[1]}</span><span aria-hidden="true">⌄</span></>
                  }>
                    {(close) => (
                      <>
                        <div className="create-voice__icon-grid">
                          {icons.map(([icon, label]) => (
                            <Button key={icon} size="sm" variant="ghost" title={label} aria-label={label} aria-pressed={draft.icon === icon} onClick={() => { patch('icon', icon); close(); }}>{icon}</Button>
                          ))}
                        </div>
                        <Button size="sm" variant="ghost" onClick={() => { patch('icon', icons[0][0]); close(); }}>Restablecer icono</Button>
                      </>
                    )}
                  </AnchoredPopover>
                </div>
              </div>
              <p className="workspace-hint">Ocupación inicial: 0/{draft.limit || '—'} usuarios</p>
            </section>
            <section className="channel-admin__stack" hidden={step !== 'access'}>
              <fieldset className="channel-admin__fieldset create-voice__grid">
                <legend>Nivel de visibilidad</legend>
                {accessModes.map((access, index) => (
                  <label className="create-voice__visibility" key={access}>
                    <input type="radio" name="visibility" checked={draft.access === access} onChange={() => patch('access', access)} />
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={voiceVisibilityIcons[access]} /></svg>
                    <span><strong>{access}</strong><small>{visibilityDescriptions[index]}</small></span>
                  </label>
                ))}
              </fieldset>
              {publicAccess ? (
                <p className="workspace-hint create-voice__access-details">Todos los miembros del canal pueden ver esta sala y conectarse a ella.</p>
              ) : (
                <div className="channel-admin__stack create-voice__access-details">
                  <label>Buscar miembros<Input type="search" placeholder="Nombre o código de usuario" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                  <div className="create-voice__grid">{renderMembers(false)}{renderMembers(true)}</div>
                </div>
              )}
            </section>
            <section className="channel-admin__stack" hidden={step !== 'communication'}>
              <p className="workspace-hint">Permisos de sesión. La aplicación en la conexión de voz está pendiente.</p>
              {permissionGroups.Voz.slice(0, communicationDescriptions.length).map((permission, index) => (
                <label key={permission} className="create-voice__permission">
                  <span><strong>{permission}</strong><small>{communicationDescriptions[index]}</small></span>
                  <input role="switch" type="checkbox" aria-label={permission} checked={draft.permissions.includes(permission)}
                    onChange={(event) => patch('permissions', event.target.checked ? [...draft.permissions, permission] : draft.permissions.filter((item) => item !== permission))} />
                </label>
              ))}
            </section>
          </div>
        </div>
        <footer className="create-voice__footer">
          <p role="status">{error}</p>
          <div className="channel-admin__actions">
            <Button variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button variant="success" type="submit">Crear sala de voz</Button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}

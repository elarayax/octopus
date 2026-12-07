import { useEffect, useRef, useState } from 'react';
import { Button, Input } from '../atoms';
import { accessModes, newPreviewItem } from './channelAdminPreview';
import { PeerAvatar } from './FriendsView';

const visibilityDescriptions = [
  'Visible y accesible para los miembros del canal.',
  'Requiere invitación o autorización explícita.',
  'Aparece en la lista, pero requiere autorización para entrar.',
  'Solo aparece para los miembros autorizados.',
];
const icons = [['♪', 'Nota musical'], ['🎧', 'Auriculares'], ['🎮', 'Juegos'], ['💬', 'Conversación'], ['🎙️', 'Micrófono']];
const dragType = 'application/x-octopus-member';

export function CreateVoiceRoom({ members, onClose, onCreate }) {
  const dialog = useRef(null);
  const nameField = useRef(null);
  const [step, setStep] = useState('general');
  const [draft, setDraft] = useState(() => ({ ...newPreviewItem('voice'), icon: '♪' }));
  const [allowed, setAllowed] = useState([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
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
    if (!draft.name.trim() || !Number.isInteger(limit) || limit < 1 || limit > 99) {
      setError(draft.name.trim() ? 'Indica un máximo de 1 a 99 participantes.' : 'Escribe el nombre de la sala.');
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
      users: members.filter(({ code }) => allowed.includes(code)).map(({ code }) => code).join(', '),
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
              <span><strong>{member.name}</strong><small>{member.code}</small></span>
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
    <dialog ref={dialog} className="channel-admin create-voice" aria-labelledby="create-voice-title" onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className="channel-admin__header">
        <div><h2 id="create-voice-title">Nueva sala de voz</h2><p>Disponible durante esta sesión</p></div>
        <Button size="sm" variant="ghost" aria-label="Cerrar" onClick={onClose}>✕</Button>
      </header>
      <form className="create-voice__form" noValidate onSubmit={submit}>
        <nav className="create-voice__steps" aria-label="Configuración de la sala">
          <Button variant="ghost" size="sm" aria-pressed={step === 'general'} onClick={() => setStep('general')}>General</Button>
          <Button variant="ghost" size="sm" aria-pressed={step === 'access'} onClick={() => setStep('access')}>Acceso y visibilidad</Button>
        </nav>
        <div className="create-voice__body">
          <section className="channel-admin__stack" hidden={step !== 'general'}>
            <label>Nombre de la sala<Input ref={nameField} value={draft.name} maxLength={80} required onChange={(event) => patch('name', event.target.value)} /></label>
            <label>Descripción<textarea className="input" rows="2" maxLength={300} value={draft.description} onChange={(event) => patch('description', event.target.value)} /></label>
            <div className="create-voice__fields">
              <label>Máximo de participantes<Input id="voice-room-limit" type="number" min="1" max="99" required value={draft.limit} onChange={(event) => patch('limit', event.target.value)} /></label>
              <label>Ícono<select className="select" value={draft.icon} onChange={(event) => patch('icon', event.target.value)}>{icons.map(([icon, label]) => <option value={icon} key={icon}>{icon} {label}</option>)}</select></label>
            </div>
            <p className="workspace-hint">Ocupación inicial: 0/{draft.limit || '—'} usuarios</p>
          </section>
          <section className="channel-admin__stack" hidden={step !== 'access'}>
            <fieldset className="channel-admin__fieldset create-voice__grid">
              <legend>Nivel de visibilidad</legend>
              {accessModes.map((access, index) => (
                <label className="create-voice__visibility" key={access}>
                  <input type="radio" name="visibility" checked={draft.access === access} onChange={() => patch('access', access)} />
                  <span><strong>{access}</strong><small>{visibilityDescriptions[index]}</small></span>
                </label>
              ))}
            </fieldset>
            <label>Buscar miembros<Input type="search" placeholder="Nombre o código de usuario" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            {draft.access === 'Público' && <p className="workspace-hint">En modo público, todos los miembros tienen acceso. La selección se conserva si cambias la visibilidad.</p>}
            <div className="create-voice__grid">{renderMembers(false)}{renderMembers(true)}</div>
          </section>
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

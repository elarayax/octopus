import { useState } from 'react';
import { Button, Input } from '../atoms';
import { PeerAvatar } from './FriendsView';

const dragType = 'application/x-octopus-member';

export function VoiceRoomMemberAccess({ members, allowed, onChange }) {
  const [search, setSearch] = useState('');

  const selectMember = (code, authorize) => {
    if (!members.some((member) => member.code === code)) return;
    onChange(authorize ? [...new Set([...allowed, code])] : allowed.filter((id) => id !== code));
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
    <div className="channel-admin__stack create-voice__access-details">
      <label>Buscar miembros<Input type="search" placeholder="Nombre o código de usuario" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <div className="create-voice__grid">{renderMembers(false)}{renderMembers(true)}</div>
    </div>
  );
}

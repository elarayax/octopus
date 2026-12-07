export const accessModes = ['Público', 'Privado', 'Visible con acceso restringido', 'Oculto'];

export const permissionGroups = {
  General: ['Visualizar espacios', 'Administrar canal', 'Crear espacios', 'Editar espacios', 'Eliminar espacios', 'Administrar roles', 'Administrar invitaciones'],
  Texto: ['Leer mensajes', 'Enviar texto', 'Enviar imágenes', 'Enviar videos', 'Enviar GIF', 'Adjuntar archivos', 'Compartir enlaces', 'Agregar reacciones', 'Editar mensajes propios', 'Eliminar mensajes propios', 'Consultar historial', 'Moderar mensajes'],
  Voz: ['Conectarse', 'Usar micrófono', 'Actividad de voz', 'Compartir pantalla', 'Permitir invitados', 'Silenciar participantes', 'Mover participantes', 'Desconectar participantes'],
  Moderación: ['Expulsar miembros', 'Prohibir acceso', 'Administrar restricciones', 'Asignar roles', 'Consultar actividad'],
};

const read = ['Leer mensajes', 'Consultar historial'];
const allContent = permissionGroups.Texto.filter((item) => item !== 'Moderar mensajes');
export const textPresets = {
  General: allContent,
  Conversación: [...read, 'Enviar texto'],
  Imágenes: [...read, 'Enviar imágenes', 'Enviar GIF'],
  Reglas: read,
  Anuncios: read,
  Privado: allContent,
  Personalizado: [],
};

const voicePermissions = permissionGroups.Voz.slice(0, 5);
const allPermissions = Object.values(permissionGroups).flat();

export function newPreviewItem(kind) {
  if (kind === 'roles') return { id: crypto.randomUUID(), name: '', description: '', color: '#9ac1ff', permissions: [] };
  return {
    id: crypto.randomUUID(), name: '', description: '', access: 'Público', roles: [], users: '',
    ...(kind === 'voice' ? { limit: 6, permissions: voicePermissions } : { type: 'General', permissions: allContent }),
  };
}

export function initialAdminPreview() {
  const room = (kind, id, name, extra = {}) => ({ ...newPreviewItem(kind), id, name, ...extra });
  return {
    voice: [
      room('voice', 'voice-general', 'Sala general'),
      room('voice', 'gaming', 'Gaming P2P'),
      room('voice', 'private-voice', 'Sala privada', { access: 'Privado', limit: 4 }),
    ],
    text: [
      room('text', 'text-general', 'General'),
      room('text', 'images', 'Imágenes', { type: 'Imágenes', permissions: textPresets.Imágenes }),
      room('text', 'rules', 'Reglas', { type: 'Reglas', permissions: read }),
      room('text', 'announcements', 'Anuncios', { type: 'Anuncios', permissions: read }),
    ],
    roles: [
      { id: 'owner', name: 'Propietario', color: '#22c55e', description: 'Control del canal principal', permissions: allPermissions },
      { id: 'admin', name: 'Administrador', color: '#5a8dee', description: '', permissions: allPermissions },
      { id: 'moderator', name: 'Moderador', color: '#f2b44c', description: '', permissions: ['Visualizar espacios', ...read, 'Silenciar participantes', 'Mover participantes', 'Moderar mensajes'] },
      { id: 'member', name: 'Miembro', color: '#a3b0bf', description: '', permissions: ['Visualizar espacios', ...allContent, ...voicePermissions] },
      { id: 'guest', name: 'Invitado', color: '#8795a4', description: '', permissions: ['Visualizar espacios', 'Leer mensajes', 'Conectarse'] },
    ],
    privacy: { access: 'Público', guests: true, approval: false },
    assignments: {},
    invites: [],
    activity: [],
  };
}

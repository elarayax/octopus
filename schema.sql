-- 1. Usuarios
CREATE TABLE IF NOT EXISTS usuario (
    id VARCHAR(255) PRIMARY KEY,
    nombre VARCHAR(255) NOT NULL
);

-- 2. Servidores
CREATE TABLE IF NOT EXISTS servidor (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre VARCHAR(255) NOT NULL
);

-- 3. Tipos de Canal
CREATE TABLE IF NOT EXISTS tipo_canal (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre VARCHAR(255) NOT NULL,
    descripcion TEXT
);

-- 4. Canales de chat
CREATE TABLE IF NOT EXISTS canal (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    codigo VARCHAR(6) NOT NULL UNIQUE,
    nombre VARCHAR(255) NOT NULL DEFAULT 'Chat P2P',
    subtitulo VARCHAR(255) DEFAULT 'Texto & Voz en Vivo',
    icono TEXT DEFAULT '🐙',
    ultima_vez DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS canales_abandonados (
    codigo VARCHAR(6) PRIMARY KEY REFERENCES canal(codigo) ON DELETE CASCADE
);

-- Configuración local por código de canal. El audio no se almacena aquí.
CREATE TABLE IF NOT EXISTS channel_sound_config (
    channel_code VARCHAR(6) PRIMARY KEY,
    config_json TEXT NOT NULL,
    version INTEGER NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (channel_code) REFERENCES canal(codigo) ON DELETE CASCADE
);

-- 5. Relación Usuarios <-> Servidores
CREATE TABLE IF NOT EXISTS usuarios_servidor (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    id_usuario VARCHAR(255) NOT NULL,
    id_servidor INTEGER NOT NULL,
    FOREIGN KEY (id_usuario) REFERENCES usuario(id) ON DELETE CASCADE,
    FOREIGN KEY (id_servidor) REFERENCES servidor(id) ON DELETE CASCADE
);

-- 6. Mensajes (Canales de Texto)
CREATE TABLE IF NOT EXISTS mensaje (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contenido TEXT NOT NULL,
    tipo VARCHAR(10) NOT NULL DEFAULT 'text',
    local_author INTEGER NOT NULL DEFAULT 0,
    local_edit TEXT,
    local_deleted INTEGER NOT NULL DEFAULT 0,
    uid TEXT,
    id_canal INTEGER NOT NULL,
    id_usuario VARCHAR(255) NOT NULL,
    creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_canal) REFERENCES canal(id) ON DELETE CASCADE,
    FOREIGN KEY (id_usuario) REFERENCES usuario(id)
);

-- Chats de texto adicionales del canal personal
CREATE TABLE IF NOT EXISTS text_chat_catalog (
    channel_code TEXT PRIMARY KEY REFERENCES canal(codigo) ON DELETE CASCADE,
    settings TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS text_chat_message (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_code TEXT NOT NULL REFERENCES canal(codigo) ON DELETE CASCADE,
    chat_id TEXT NOT NULL,
    sender TEXT NOT NULL,
    body TEXT NOT NULL,
    author_code TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'text',
    edited INTEGER NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS text_chat_message_history ON text_chat_message(channel_code, chat_id, id);

CREATE TABLE IF NOT EXISTS channel_admin_config (
    channel_code TEXT PRIMARY KEY,
    owner_code TEXT NOT NULL,
    settings TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS channel_admin_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_code TEXT NOT NULL,
    actor_code TEXT NOT NULL,
    action TEXT NOT NULL,
    result TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS channel_admin_activity_channel ON channel_admin_activity(channel_code, id);
CREATE TABLE IF NOT EXISTS channel_invitation (
    code TEXT PRIMARY KEY,
    channel_code TEXT NOT NULL,
    owner_code TEXT NOT NULL,
    role_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    max_uses INTEGER NOT NULL,
    uses INTEGER NOT NULL DEFAULT 0,
    revoked INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS channel_membership (
    channel_code TEXT NOT NULL,
    user_code TEXT NOT NULL,
    public_key TEXT NOT NULL,
    role_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    PRIMARY KEY(channel_code, user_code)
);

CREATE TABLE IF NOT EXISTS direct_message (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    peer TEXT NOT NULL,
    token TEXT NOT NULL,
    own INTEGER NOT NULL,
    delivered INTEGER NOT NULL DEFAULT 0,
    seen INTEGER NOT NULL DEFAULT 0,
    read_by_peer INTEGER NOT NULL DEFAULT 0,
    send_failed INTEGER NOT NULL DEFAULT 0,
    sender TEXT NOT NULL,
    kind TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(peer, own, token)
);
CREATE INDEX IF NOT EXISTS direct_message_history ON direct_message(peer, id);
CREATE INDEX IF NOT EXISTS direct_message_outbox ON direct_message(peer) WHERE own = 1 AND delivered = 0;

CREATE TABLE IF NOT EXISTS friend_contact (
    peer TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT NOT NULL
);

-- 7. Publicaciones de Foro (Posts)
CREATE TABLE IF NOT EXISTS foro_post (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    titulo VARCHAR(255) NOT NULL,
    archivo_md_path TEXT NOT NULL,
    id_canal INTEGER NOT NULL,
    id_usuario VARCHAR(255) NOT NULL,
    creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_canal) REFERENCES canal(id) ON DELETE CASCADE,
    FOREIGN KEY (id_usuario) REFERENCES usuario(id)
);

-- 8. Comentarios de Foro
CREATE TABLE IF NOT EXISTS foro_comentario (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contenido TEXT NOT NULL,
    id_post INTEGER NOT NULL,
    id_usuario VARCHAR(255) NOT NULL,
    creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (id_post) REFERENCES foro_post(id) ON DELETE CASCADE,
    FOREIGN KEY (id_usuario) REFERENCES usuario(id)
);

-- ==========================================
--  MIEMBROS DEL CANAL (directorio persistente)
-- ==========================================
CREATE TABLE IF NOT EXISTS miembro (
    codigo VARCHAR(6) PRIMARY KEY,
    nombre VARCHAR(255) NOT NULL,
    avatar TEXT,
    ultima_vez DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- ==========================================
--  CONFIGURACIÓN DE LA APP (clave-valor)
-- ==========================================
CREATE TABLE IF NOT EXISTS configuracion (
    clave VARCHAR(255) PRIMARY KEY,
    valor TEXT
);

-- ==========================================
--  DATOS INICIALES POR DEFECTO
-- ==========================================
INSERT OR IGNORE INTO tipo_canal (id, nombre, descripcion) VALUES
(1, 'Texto', 'Canal de chat en tiempo real'),
(2, 'Voz', 'Canal para transmisión de audio'),
(3, 'Foro', 'Canal para publicaciones organizadas en Markdown');

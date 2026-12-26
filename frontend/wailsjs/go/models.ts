export namespace main {
	
	export class AdminActivity {
	    id: number;
	    actor: string;
	    action: string;
	    result: string;
	    time: string;
	
	    static createFrom(source: any = {}) {
	        return new AdminActivity(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.actor = source["actor"];
	        this.action = source["action"];
	        this.result = source["result"];
	        this.time = source["time"];
	    }
	}
	export class AudioPrefs {
	    micGain: number;
	    playbackGain: number;
	
	    static createFrom(source: any = {}) {
	        return new AudioPrefs(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.micGain = source["micGain"];
	        this.playbackGain = source["playbackGain"];
	    }
	}
	export class CanalEntry {
	    codigo: string;
	    nombre: string;
	    subtitulo: string;
	    icono: string;
	    ultimaVez: string;
	
	    static createFrom(source: any = {}) {
	        return new CanalEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.codigo = source["codigo"];
	        this.nombre = source["nombre"];
	        this.subtitulo = source["subtitulo"];
	        this.icono = source["icono"];
	        this.ultimaVez = source["ultimaVez"];
	    }
	}
	export class ChannelInfo {
	    nombre: string;
	    subtitulo: string;
	    icono: string;
	
	    static createFrom(source: any = {}) {
	        return new ChannelInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.nombre = source["nombre"];
	        this.subtitulo = source["subtitulo"];
	        this.icono = source["icono"];
	    }
	}
	export class ChannelInvitation {
	    id: string;
	    role: string;
	    expires: number;
	    uses: number;
	    maximum: number;
	    revoked: boolean;
	
	    static createFrom(source: any = {}) {
	        return new ChannelInvitation(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.role = source["role"];
	        this.expires = source["expires"];
	        this.uses = source["uses"];
	        this.maximum = source["maximum"];
	        this.revoked = source["revoked"];
	    }
	}
	export class ChannelMemberAccess {
	    code: string;
	    role: string;
	    status: string;
	
	    static createFrom(source: any = {}) {
	        return new ChannelMemberAccess(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.code = source["code"];
	        this.role = source["role"];
	        this.status = source["status"];
	    }
	}
	export class SoundSelections {
	    userJoined?: string;
	    userLeft?: string;
	    peerConnected?: string;
	    localVoiceActivated?: string;
	
	    static createFrom(source: any = {}) {
	        return new SoundSelections(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.userJoined = source["userJoined"];
	        this.userLeft = source["userLeft"];
	        this.peerConnected = source["peerConnected"];
	        this.localVoiceActivated = source["localVoiceActivated"];
	    }
	}
	export class ChannelSoundConfig {
	    version: number;
	    sounds: SoundSelections;
	    users: Record<string, SoundSelections>;
	
	    static createFrom(source: any = {}) {
	        return new ChannelSoundConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.version = source["version"];
	        this.sounds = this.convertValues(source["sounds"], SoundSelections);
	        this.users = this.convertValues(source["users"], SoundSelections, true);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ChatAttachment {
	    name: string;
	    data: string;
	
	    static createFrom(source: any = {}) {
	        return new ChatAttachment(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.data = source["data"];
	    }
	}
	export class DirectMessage {
	    channelCode?: string;
	    id?: number;
	    own?: boolean;
	    edited?: boolean;
	    sender: string;
	    text: string;
	    kind: string;
	    image?: string;
	    time?: string;
	    file?: ChatAttachment;
	    peer: string;
	    pending: boolean;
	    delivered: boolean;
	    read: boolean;
	    failed: boolean;
	    seen: boolean;
	
	    static createFrom(source: any = {}) {
	        return new DirectMessage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.channelCode = source["channelCode"];
	        this.id = source["id"];
	        this.own = source["own"];
	        this.edited = source["edited"];
	        this.sender = source["sender"];
	        this.text = source["text"];
	        this.kind = source["kind"];
	        this.image = source["image"];
	        this.time = source["time"];
	        this.file = this.convertValues(source["file"], ChatAttachment);
	        this.peer = source["peer"];
	        this.pending = source["pending"];
	        this.delivered = source["delivered"];
	        this.read = source["read"];
	        this.failed = source["failed"];
	        this.seen = source["seen"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class FriendContact {
	    code: string;
	    name: string;
	    status: string;
	
	    static createFrom(source: any = {}) {
	        return new FriendContact(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.code = source["code"];
	        this.name = source["name"];
	        this.status = source["status"];
	    }
	}
	export class Message {
	    channelCode?: string;
	    id?: number;
	    own?: boolean;
	    edited?: boolean;
	    sender: string;
	    text: string;
	    kind: string;
	    image?: string;
	    time?: string;
	    file?: ChatAttachment;
	
	    static createFrom(source: any = {}) {
	        return new Message(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.channelCode = source["channelCode"];
	        this.id = source["id"];
	        this.own = source["own"];
	        this.edited = source["edited"];
	        this.sender = source["sender"];
	        this.text = source["text"];
	        this.kind = source["kind"];
	        this.image = source["image"];
	        this.time = source["time"];
	        this.file = this.convertValues(source["file"], ChatAttachment);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ModLayout {
	    themeName: string;
	    sidebarPosition: string;
	    panels: Record<string, boolean>;
	
	    static createFrom(source: any = {}) {
	        return new ModLayout(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.themeName = source["themeName"];
	        this.sidebarPosition = source["sidebarPosition"];
	        this.panels = source["panels"];
	    }
	}
	export class ModSoundAsset {
	    filename: string;
	    mimeType: string;
	    data: string;
	
	    static createFrom(source: any = {}) {
	        return new ModSoundAsset(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.filename = source["filename"];
	        this.mimeType = source["mimeType"];
	        this.data = source["data"];
	    }
	}
	export class NodeInfo {
	    code: string;
	    multiAddr: string;
	
	    static createFrom(source: any = {}) {
	        return new NodeInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.code = source["code"];
	        this.multiAddr = source["multiAddr"];
	    }
	}
	
	export class UserEntry {
	    name: string;
	    online: boolean;
	    avatar: string;
	    self: boolean;
	    code?: string;
	    voiceStatus?: string;
	    voiceMuted?: boolean;
	    voiceDeafened?: boolean;
	    voiceSpace?: string;
	    adminMuted?: boolean;
	    adminDeafened?: boolean;
	
	    static createFrom(source: any = {}) {
	        return new UserEntry(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.online = source["online"];
	        this.avatar = source["avatar"];
	        this.self = source["self"];
	        this.code = source["code"];
	        this.voiceStatus = source["voiceStatus"];
	        this.voiceMuted = source["voiceMuted"];
	        this.voiceDeafened = source["voiceDeafened"];
	        this.voiceSpace = source["voiceSpace"];
	        this.adminMuted = source["adminMuted"];
	        this.adminDeafened = source["adminDeafened"];
	    }
	}
	export class VoiceSpace {
	    id: string;
	    name: string;
	    icon: string;
	    limit: number;
	    access: string;
	    users?: string[];
	    locked?: boolean;
	    roles?: string[];
	    permissions?: string[];
	    overrides?: Record<string, Array<string>>;
	
	    static createFrom(source: any = {}) {
	        return new VoiceSpace(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.icon = source["icon"];
	        this.limit = source["limit"];
	        this.access = source["access"];
	        this.users = source["users"];
	        this.locked = source["locked"];
	        this.roles = source["roles"];
	        this.permissions = source["permissions"];
	        this.overrides = source["overrides"];
	    }
	}

}


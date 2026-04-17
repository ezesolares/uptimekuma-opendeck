import { io, Socket } from 'socket.io-client';
import { logger } from './logger';

// --- Interfaces de Uptime Kuma ---

export interface Monitor {
  id: number;
  name: string;
  type: string;
  active: boolean;
  parent?: number;
}

export interface MonitorList {
  [id: string]: Monitor;
}

export interface Heartbeat {
  monitorID: number;
  status: number; // 0=DOWN, 1=UP, 2=PENDING, 3=MAINTENANCE
  time: string;
  msg: string;
  ping?: number;
}

/** Datos de visualización enviados al coordinador (index.ts) */
export interface MonitorDisplayData {
  monitorState: 'UP' | 'DOWN' | 'PAUSED' | 'WAITING' | 'ERROR';
  name: string;
  avgPing?: number;       // ms
  currentPing?: number;   // ms (último heartbeat)
  uptime24h?: number;     // fracción 0–1
  uptime30d?: number;     // fracción 0–1
}

/** Configuración del botón (desde el Property Inspector) */
export interface PluginSettings {
  url: string;
  token?: string;
  username?: string;
  password?: string;
  monitorType: 'SINGLE' | 'GROUP' | 'ALL';
  targetID?: number;
  defaultMetric?: 'avgPing' | 'currentPing' | 'uptime24h' | 'uptime30d';
  buttonAction?: 'cycleMetric' | 'togglePause';
  /** Nombre personalizado para el botón. Si está vacío, usa el nombre de Uptime Kuma. */
  customName?: string;
}

// Estado interno por monitor
interface MonitorState extends Monitor {
  avgPing?: number;
  currentPing?: number;
  uptime24h?: number;
  uptime30d?: number;
  lastHeartbeat?: Heartbeat;
}

export class UptimeKumaPlugin {
  private socket: Socket | null = null;
  private monitors: { [id: number]: MonitorState } = {};
  private settings: PluginSettings;

  /** Callback invocado cada vez que hay un cambio de visualización */
  private onDataUpdate: (data: MonitorDisplayData) => void;

  /** Hook opcional para notificar lista de monitores al PI */
  public onMonitorListUpdate?: (monitors: MonitorList) => void;

  constructor(
    settings: PluginSettings,
    onDataUpdate: (data: MonitorDisplayData) => void
  ) {
    this.settings = settings;
    this.onDataUpdate = onDataUpdate;
  }

  // ---------------------------------------------------------------------------
  // Conexión
  // ---------------------------------------------------------------------------

  public connect() {
    logger.info('[UptimeKuma] Conectando a: ' + this.settings.url);

    if (this.socket) {
      this.disconnect();
    }

    if (!this.settings.url) {
      logger.error('[UptimeKuma] URL no configurada.');
      return;
    }

    // Estado inicial: esperando
    this.onDataUpdate({ monitorState: 'WAITING', name: 'Conectando...' });

    this.socket = io(this.settings.url, {
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: Infinity,
      transports: ['websocket'],
      extraHeaders: {
        Origin: this.settings.url,
        'User-Agent': 'Mozilla/5.0 (compatible; OpenDeck-UptimeKuma/1.0)',
      },
    });

    this.socket.on('connect', () => {
      logger.info('[UptimeKuma] Socket conectado. Autenticando...');
      this.authenticate();
    });

    this.socket.on('connect_error', (err) => {
      logger.error('[UptimeKuma] Error de conexión:', err.message);
      this.onDataUpdate({ monitorState: 'ERROR', name: err.message });
    });

    this.socket.on('disconnect', (reason) => {
      logger.warn('[UptimeKuma] Desconectado:', reason);
      this.onDataUpdate({ monitorState: 'WAITING', name: 'Reconectando...' });
    });

    this.socket.on('monitorList', (data: MonitorList) => {
      logger.info(`[UptimeKuma] monitorList recibido. Total: ${Object.keys(data).length}`);
      for (const key in data) {
        const m = data[key];
        if (!this.monitors[m.id]) {
          this.monitors[m.id] = { ...m };
        } else {
          this.monitors[m.id].name   = m.name;
          this.monitors[m.id].active = m.active;
          this.monitors[m.id].type   = m.type;
          this.monitors[m.id].parent = m.parent;
        }
      }
      this.evaluateAndNotify();
      if (this.onMonitorListUpdate) {
        this.onMonitorListUpdate(data);
      }
    });

    this.socket.on('heartbeat', (data: Heartbeat) => {
      if (this.monitors[data.monitorID]) {
        this.monitors[data.monitorID].lastHeartbeat = data;
        if (data.ping !== undefined) {
          this.monitors[data.monitorID].currentPing = data.ping;
        }
      }
      this.evaluateAndNotify();
    });

    this.socket.on('heartbeatList', (monitorID: number, list: Heartbeat[]) => {
      if (list && list.length > 0) {
        const last = list[list.length - 1];
        if (!this.monitors[monitorID]) return;
        this.monitors[monitorID].lastHeartbeat = last;
        if (last.ping !== undefined) {
          this.monitors[monitorID].currentPing = last.ping;
        }
      }
      this.evaluateAndNotify();
    });

    this.socket.on('avgPing', (monitorID: number, avgPing: number) => {
      if (this.monitors[monitorID]) {
        this.monitors[monitorID].avgPing = avgPing;
      }
      this.evaluateAndNotify();
    });

    this.socket.on('uptime', (monitorID: number, period: number, percent: number) => {
      if (!this.monitors[monitorID]) return;
      if (period === 24) {
        this.monitors[monitorID].uptime24h = percent;
      } else if (period === 720) {
        this.monitors[monitorID].uptime30d = percent;
      }
      this.evaluateAndNotify();
    });
  }

  // ---------------------------------------------------------------------------
  // Autenticación
  // ---------------------------------------------------------------------------

  private authenticate() {
    if (!this.socket) return;

    if (this.settings.token) {
      logger.info('[UptimeKuma] Autenticando con token...');
      this.socket.emit('loginByToken', this.settings.token, (result: any) => {
        if (result?.ok) {
          logger.info('[UptimeKuma] Autenticación por token exitosa.');
        } else {
          logger.error('[UptimeKuma] Fallo loginByToken:', result?.msg);
          // Fallback al login con usuario/contraseña si hay credenciales
          if (this.settings.username && this.settings.password) {
            this.loginWithCredentials();
          } else {
            this.onDataUpdate({ monitorState: 'ERROR', name: result?.msg || 'Auth error' });
          }
        }
      });
    } else if (this.settings.username && this.settings.password) {
      this.loginWithCredentials();
    }
  }

  private loginWithCredentials() {
    logger.info('[UptimeKuma] Login con usuario/contraseña...');
    this.socket?.emit(
      'login',
      {
        username: this.settings.username,
        password: this.settings.password,
      },
      (result: any) => {
        if (result?.ok) {
          logger.info('[UptimeKuma] Login con credenciales exitoso.');
        } else {
          logger.error('[UptimeKuma] Fallo de login:', result?.msg);
          this.onDataUpdate({ monitorState: 'ERROR', name: result?.msg || 'Auth error' });
        }
      }
    );
  }

  // ---------------------------------------------------------------------------
  // Pausar / Reanudar
  // ---------------------------------------------------------------------------

  public pauseMonitor(monitorID: number, cb: (result: any) => void = () => {}) {
    this.socket?.emit('pauseMonitor', monitorID, cb);
  }

  public resumeMonitor(monitorID: number, cb: (result: any) => void = () => {}) {
    this.socket?.emit('resumeMonitor', monitorID, cb);
  }

  // ---------------------------------------------------------------------------
  // Evaluación y notificación
  // ---------------------------------------------------------------------------

  private evaluateAndNotify() {
    const { monitorType, targetID } = this.settings;

    // Filtrar los monitores relevantes para ESTE botón
    const relevant = Object.values(this.monitors).filter((m) => {
      if (monitorType === 'SINGLE') return m.id === Number(targetID);
      if (monitorType === 'GROUP')  return m.parent === Number(targetID);
      return true; // ALL
    });

    if (relevant.length === 0) {
      const msg =
        Object.keys(this.monitors).length === 0 ? 'Cargando...' : 'Sin monitor';
      this.onDataUpdate({ monitorState: 'WAITING', name: msg });
      return;
    }

    // Para SINGLE, enriquecemos con todas las métricas disponibles
    if (monitorType === 'SINGLE' && relevant.length === 1) {
      const m = relevant[0];

      if (!m.active) {
        this.onDataUpdate({
          monitorState: 'PAUSED',
          name: m.name,
          avgPing: m.avgPing,
          currentPing: m.currentPing,
          uptime24h: m.uptime24h,
          uptime30d: m.uptime30d,
        });
        return;
      }

      if (!m.lastHeartbeat) {
        this.onDataUpdate({ monitorState: 'WAITING', name: m.name });
        return;
      }

      const state: MonitorDisplayData['monitorState'] =
        m.lastHeartbeat.status === 1 ? 'UP' : 'DOWN';

      this.onDataUpdate({
        monitorState: state,
        name: m.name,
        avgPing: m.avgPing,
        currentPing: m.currentPing,
        uptime24h: m.uptime24h,
        uptime30d: m.uptime30d,
      });
      return;
    }

    // Para GROUP o ALL: estado agregado (cualquier DOWN → botón rojo)
    let anyDown    = false;
    let anyWaiting = false;
    let groupName  = monitorType === 'GROUP'
      ? (this.monitors[Number(targetID)]?.name || `Grupo ${targetID}`)
      : 'Todos';

    for (const m of relevant) {
      if (!m.active) continue; // los pausados no afectan al grupo
      if (!m.lastHeartbeat) { anyWaiting = true; continue; }
      if (m.lastHeartbeat.status !== 1) anyDown = true;
    }

    if (anyDown) {
      this.onDataUpdate({ monitorState: 'DOWN', name: groupName });
    } else if (anyWaiting) {
      this.onDataUpdate({ monitorState: 'WAITING', name: groupName });
    } else {
      this.onDataUpdate({ monitorState: 'UP', name: groupName });
    }
  }

  // ---------------------------------------------------------------------------
  // Utilidades públicas
  // ---------------------------------------------------------------------------

  public disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      logger.info('[UptimeKuma] Socket desconectado.');
    }
  }

  public updateSettings(newSettings: PluginSettings) {
    const old = this.settings;
    const connectionChanged =
      old.url !== newSettings.url ||
      old.token !== newSettings.token ||
      old.username !== newSettings.username ||
      old.password !== newSettings.password;

    this.settings = newSettings;

    if (connectionChanged) {
      logger.info('[UptimeKuma] Ajustes de conexión cambiados. Reconectando...');
      this.connect();
    } else {
      // Si solo cambió el targetID o customName, re-evaluamos con lo que ya tenemos
      logger.debug('[UptimeKuma] Ajustes visuales cambiados. Actualizando sin reconectar.');
      this.evaluateAndNotify();
    }
  }

  public getMonitors(): MonitorList {
    // Convertir MonitorState → Monitor para la respuesta al PI
    const result: MonitorList = {};
    for (const id in this.monitors) {
      const m = this.monitors[id];
      result[id] = { id: m.id, name: m.name, type: m.type, active: m.active, parent: m.parent };
    }
    return result;
  }
}

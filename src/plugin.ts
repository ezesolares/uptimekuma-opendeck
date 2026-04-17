import { io, Socket } from "socket.io-client";
import { logger } from './logger';

// --- Interfaces para Uptime Kuma ---
export interface Monitor {
  id: number;
  name: string;
  type: string;
  parent?: number; // Para identificar si pertenece a un grupo
}

export interface MonitorList {
  [id: string]: Monitor;
}

export interface Heartbeat {
  monitorID: number;
  status: number; // 0 = DOWN, 1 = UP, 2 = PENDING, 3 = MAINTENANCE
  time: string;
  msg: string;
}

export interface HeartbeatList {
  [id: string]: Heartbeat[];
}

// Configuración obtenida desde OpenDeck (Property Inspector)
export interface PluginSettings {
  url: string;
  token?: string;
  username?: string;
  password?: string;
  monitorType: "SINGLE" | "GROUP" | "ALL";
  targetID?: number; // Necesario para SINGLE y GROUP
}

export class UptimeKumaPlugin {
  private socket: Socket | null = null;
  private monitors: MonitorList = {};
  private heartbeats: { [id: number]: Heartbeat } = {};
  private settings: PluginSettings;
  
  // Función callback para enviar el estado de vuelta a OpenDeck
  private onStateChangeCallback: (state: number, title?: string) => void;

  constructor(settings: PluginSettings, onStateChange: (state: number, title?: string) => void) {
    this.settings = settings;
    this.onStateChangeCallback = onStateChange;
  }

  /**
   * Inicializa la conexión mediante Socket.io
   */
  public connect() {
    logger.info("[UptimeKuma] connect() invocado. URL: " + this.settings.url);

    if (this.socket) {
      this.disconnect();
    }

    if (!this.settings.url) {
      logger.error("[UptimeKuma] URL de instancia no configurada.");
      return;
    }

    // Al iniciar, colocamos la tecla en amarillo (cargando/pendiente)
    this.onStateChangeCallback(2);

    this.socket = io(this.settings.url, {
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: Infinity
    });

    this.socket.on("connect", () => {
      if (this.settings.token) {
        logger.info("[UptimeKuma] Conectado. Enviando login con token a " + this.settings.url);
        this.socket?.emit("login", {
          token: this.settings.token
        }, (result: any) => {
          this.handleLoginResult(result);
        });
      } else if (this.settings.username && this.settings.password) {
        logger.info("[UptimeKuma] Conectado. Enviando login con usuario/password a " + this.settings.url);
        this.socket?.emit("login", {
          username: this.settings.username,
          password: this.settings.password
        }, (result: any) => {
          this.handleLoginResult(result);
        });
      }

      // Fallback por compatibilidad
      if (this.settings.token) {
        this.socket?.emit("loginByToken", this.settings.token, (result: any) => {
          if (result && result.ok) logger.info("[UptimeKuma] loginByToken exitoso.");
        });
      }
    });

    this.socket.on("connect_error", (err) => {
      logger.error("[UptimeKuma] Error de conexión:", err.message);
      this.onStateChangeCallback(0); // Poner en Rojo por error de conexión
    });

    this.socket.on("error", (err) => {
      logger.error("[UptimeKuma] Error de socket:", err);
    });

    this.socket.on("info", (msg) => {
      logger.info("[UptimeKuma] Info del servidor:", msg);
    });

    this.socket.on("disconnect", (reason) => {
      logger.warn("[UptimeKuma] Desconectado:", reason);
      this.onStateChangeCallback(2); 
    });

    this.socket.on("monitorList", (data: MonitorList) => {
      this.monitors = data;
      this.evaluateState();
      logger.info(`[UptimeKuma] Lista de monitores actualizada. Total: ${Object.keys(data).length}`);
      
      if (typeof (this as any).onMonitorListUpdate === "function") {
        (this as any).onMonitorListUpdate(data);
      }
    });

    this.socket.on("heartbeat", (data: Heartbeat) => {
      this.heartbeats[data.monitorID] = data;
      this.evaluateState();
    });

    this.socket.on("heartbeatList", (data: HeartbeatList) => {
      for (const monitorId in data) {
        const hbList = data[monitorId];
        if (hbList && hbList.length > 0) {
          this.heartbeats[Number(monitorId)] = hbList[hbList.length - 1];
        }
      }
      this.evaluateState();
    });
  }

  private handleLoginResult(result: any) {
    if (result && result.ok) {
      logger.info("[UptimeKuma] Autenticación exitosa (callback).");
    } else {
      logger.error("[UptimeKuma] Error de autenticación (callback):", result?.msg || JSON.stringify(result));
      this.onStateChangeCallback(0); 
    }
  }

  /**
   * Cierra el socket para limpiar recursos.
   */
  public disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      logger.info("[UptimeKuma] Socket desconectado globalmente.");
    }
  }

  /**
   * Permite actualizar en caliente los ajustes desde la UI
   */
  public updateSettings(newSettings: PluginSettings) {
    this.settings = newSettings;
    this.connect(); 
  }

  /**
   * Evalúa el estado general según los filtros impuestos (SINGLE, GROUP o ALL)
   */
  private evaluateState() {
    const { monitorType, targetID } = this.settings;
    
    // 1. Validar configuración inicial
    if (monitorType !== "ALL" && !targetID) {
      logger.info(`[UptimeKuma] evaluateState: Sin targetID para modo ${monitorType}.`);
      this.onStateChangeCallback(2, "Configurar\nMonitor");
      return;
    }

    let isAnyDown = false;
    let isPending = false;
    let hasMonitorsToEval = false;

    // 2. Filtrar monitores
    const monitorsToEvaluate = Object.values(this.monitors).filter(monitor => {
      if (monitorType === "SINGLE") {
        return monitor.id === Number(targetID);
      }
      if (monitorType === "GROUP") {
        return monitor.parent === Number(targetID);
      }
      return true;
    });

    if (monitorsToEvaluate.length === 0) {
      const msg = Object.keys(this.monitors).length === 0 ? "Cargando..." : "Monitor no\nencontrado";
      logger.info(`[UptimeKuma] evaluateState: No hay monitores para evaluar (${msg}).`);
      this.onStateChangeCallback(2, msg);
      return;
    }

    // 3. Calcular estado
    let title = "";
    if (monitorType === "SINGLE" && monitorsToEvaluate.length === 1) {
       title = monitorsToEvaluate[0].name + "\n";
    } else {
       title = `${monitorType}\n`;
    }

    for (const monitor of monitorsToEvaluate) {
      hasMonitorsToEval = true;
      const lastHeartbeat = this.heartbeats[monitor.id];

      if (!lastHeartbeat) {
        isPending = true;
        continue;
      }

      if (lastHeartbeat.status === 0) {
        isAnyDown = true;
      } else if (lastHeartbeat.status === 2 || lastHeartbeat.status === 3) {
        isPending = true;
      }
    }

    if (isAnyDown) {
      this.onStateChangeCallback(0, title + "DOWN");
    } else if (isPending) {
      this.onStateChangeCallback(2, title + "ESPERANDO");
    } else {
      this.onStateChangeCallback(1, title + "UP");
    }
  }

  public getMonitors(): MonitorList {
    return this.monitors;
  }
}

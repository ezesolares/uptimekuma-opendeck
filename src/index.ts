import { WebSocket } from 'ws';
import { UptimeKumaPlugin, PluginSettings, MonitorDisplayData, MonitorList } from './plugin';
import { statusImage, STATUS_COLORS } from './images';
import { logger } from './logger';

// ---------------------------------------------------------------------------
// Tipos de métricas disponibles
// ---------------------------------------------------------------------------
type MetricKey = 'avgPing' | 'currentPing' | 'uptime24h' | 'uptime30d';

const METRIC_CYCLE: MetricKey[] = ['avgPing', 'currentPing', 'uptime24h', 'uptime30d'];

const METRIC_LABELS: Record<MetricKey, string> = {
  avgPing:     'Avg Ping',
  currentPing: 'Ping actual',
  uptime24h:   'Uptime 24h',
  uptime30d:   'Uptime 30d',
};

// ---------------------------------------------------------------------------
// Estado global
// ---------------------------------------------------------------------------

/** Una instancia de UptimeKumaPlugin por contexto de botón */
const instances: { [context: string]: UptimeKumaPlugin } = {};

/** Últimos datos recibidos por contexto (para re-renderizar al ciclar métrica) */
const lastData: { [context: string]: MonitorDisplayData } = {};

/** Métrica activa por contexto */
const activeMetric: { [context: string]: MetricKey } = {};

let websocket: WebSocket | null = null;

// ---------------------------------------------------------------------------
// Helpers de visualización
// ---------------------------------------------------------------------------

/** Formatea el valor de la métrica en una cadena legible */
function formatMetric(data: MonitorDisplayData, metric: MetricKey): { text: string; info: string } {
  switch (metric) {
    case 'avgPing':
      return {
        text: data.avgPing != null ? `${Math.round(data.avgPing)}ms` : '--ms',
        info: METRIC_LABELS.avgPing,
      };
    case 'currentPing':
      return {
        text: data.currentPing != null ? `${Math.round(data.currentPing)}ms` : '--ms',
        info: METRIC_LABELS.currentPing,
      };
    case 'uptime24h':
      return {
        text: data.uptime24h != null
          ? `${(data.uptime24h * 100).toLocaleString('en', { maximumFractionDigits: 1 })}%`
          : '--%',
        info: METRIC_LABELS.uptime24h,
      };
    case 'uptime30d':
      return {
        text: data.uptime30d != null
          ? `${(data.uptime30d * 100).toLocaleString('en', { maximumFractionDigits: 1 })}%`
          : '--%',
        info: METRIC_LABELS.uptime30d,
      };
  }
}

/** Construye y envía la imagen SVG al botón según el estado actual */
function renderButton(context: string) {
  if (!websocket || websocket.readyState !== WebSocket.OPEN) return;

  const data = lastData[context];
  if (!data) return;

  const metric = activeMetric[context] || 'avgPing';
  let svgImage: string;

  switch (data.monitorState) {
    case 'UP': {
      const { text, info } = formatMetric(data, metric);
      svgImage = statusImage(text, info, STATUS_COLORS.UP);
      break;
    }
    case 'DOWN':
      svgImage = statusImage('DOWN', data.name, STATUS_COLORS.DOWN);
      break;
    case 'PAUSED': {
      const { text, info } = formatMetric(data, metric);
      svgImage = statusImage(text, `⏸ ${info}`, STATUS_COLORS.PAUSED);
      break;
    }
    case 'ERROR':
      svgImage = statusImage('ERROR', data.name.substring(0, 12), STATUS_COLORS.ERROR);
      break;
    case 'WAITING':
    default:
      svgImage = statusImage('...', data.name.substring(0, 12), STATUS_COLORS.WAITING);
      break;
  }

  websocket.send(JSON.stringify({
    event: 'setImage',
    context,
    payload: { image: svgImage, target: 0 },
  }));
}

/** Envía la lista de monitores al Property Inspector */
function sendMonitorListToPI(context: string, monitors: MonitorList) {
  if (!websocket || websocket.readyState !== WebSocket.OPEN) return;
  websocket.send(JSON.stringify({
    event: 'sendToPropertyInspector',
    context,
    payload: { command: 'MONITORS_LIST', monitors },
  }));
}

// ---------------------------------------------------------------------------
// Argumentos OpenDeck
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
let port = '';
let pluginUUID = '';
let registerEvent = '';

for (let i = 0; i < args.length; i++) {
  if (args[i] === '-port')          port          = args[++i];
  else if (args[i] === '-pluginUUID')    pluginUUID    = args[++i];
  else if (args[i] === '-registerEvent') registerEvent = args[++i];
}

logger.info(`[Index] Iniciando. UUID: ${pluginUUID}, Puerto: ${port}`);

// ---------------------------------------------------------------------------
// WebSocket con OpenDeck
// ---------------------------------------------------------------------------

if (port && pluginUUID && registerEvent) {
  websocket = new WebSocket(`ws://127.0.0.1:${port}`);

  websocket.on('open', () => {
    logger.info('[Index] WebSocket conectado a OpenDeck. Registrando...');
    websocket?.send(JSON.stringify({ event: registerEvent, uuid: pluginUUID }));
  });

  websocket.on('message', (raw: string) => {
    let json: any;
    try { json = JSON.parse(raw); } catch { return; }

    const event   = json.event   as string;
    const context = json.context as string;

    logger.info(`[Index] Evento: ${event}`, context ? { context } : undefined);

    // ------------------------------------------------------------------
    // willAppear: el botón aparece en pantalla
    // ------------------------------------------------------------------
    if (event === 'willAppear') {
      const settings = (json.payload?.settings || {}) as PluginSettings;

      // Establecer la métrica inicial desde los settings guardados
      activeMetric[context] = settings.defaultMetric || 'avgPing';

      if (instances[context]) {
        instances[context].updateSettings(settings);
        return;
      }

      const instance = new UptimeKumaPlugin(settings, (data: MonitorDisplayData) => {
        lastData[context] = data;
        renderButton(context);
      });

      instance.onMonitorListUpdate = (monitors) => {
        sendMonitorListToPI(context, monitors);
      };

      instances[context] = instance;
      instance.connect();
    }

    // ------------------------------------------------------------------
    // willDisappear: el botón sale de pantalla
    // ------------------------------------------------------------------
    else if (event === 'willDisappear') {
      if (instances[context]) {
        instances[context].disconnect();
        delete instances[context];
        delete lastData[context];
        delete activeMetric[context];
      }
    }

    // ------------------------------------------------------------------
    // didReceiveSettings: ajustes actualizados desde el PI
    // ------------------------------------------------------------------
    else if (event === 'didReceiveSettings') {
      const settings = (json.payload?.settings || {}) as PluginSettings;
      // Sincronizar la métrica activa si el usuario cambió el default en el PI
      if (settings.defaultMetric) {
        activeMetric[context] = settings.defaultMetric;
      }
      if (instances[context]) {
        instances[context].updateSettings(settings);
      }
    }

    // ------------------------------------------------------------------
    // keyDown: botón presionado físicamente
    // ------------------------------------------------------------------
    else if (event === 'keyDown') {
      const settings = (json.payload?.settings || {}) as PluginSettings;
      const buttonAction = settings.buttonAction || 'cycleMetric';

      if (buttonAction === 'togglePause') {
        // Pausar / reanudar el monitor
        const instance = instances[context];
        if (!instance) return;
        const monitors = instance.getMonitors();
        const targetID = Number(settings.targetID);
        const monitor  = monitors[targetID];
        if (!monitor) return;

        if (monitor.active) {
          logger.info(`[Index] Pausando monitor ${targetID}`);
          instance.pauseMonitor(targetID, (res) => {
            if (!res?.ok) logger.warn('[Index] No se pudo pausar:', res);
          });
        } else {
          logger.info(`[Index] Reanudando monitor ${targetID}`);
          instance.resumeMonitor(targetID, (res) => {
            if (!res?.ok) logger.warn('[Index] No se pudo reanudar:', res);
          });
        }
      } else {
        // Ciclar la métrica activa
        const current = activeMetric[context] || 'avgPing';
        const idx     = METRIC_CYCLE.indexOf(current as MetricKey);
        activeMetric[context] = METRIC_CYCLE[(idx + 1) % METRIC_CYCLE.length];
        logger.info(`[Index] Métrica cambiada a: ${activeMetric[context]} para ctx: ${context}`);
        // Re-renderizar el botón con la nueva métrica
        renderButton(context);
      }
    }

    // ------------------------------------------------------------------
    // sendToPlugin: mensajes desde el Property Inspector
    // ------------------------------------------------------------------
    else if (event === 'sendToPlugin') {
      const payload = json.payload;

      if (payload?.command === 'GET_MONITORS') {
        logger.info(`[Index] GET_MONITORS solicitado para ctx: ${context}`);
        const instance = instances[context];
        if (instance) {
          sendMonitorListToPI(context, instance.getMonitors());
        } else {
          logger.warn('[Index] No hay instancia para este contexto aún.');
        }
      }
    }
  });

  websocket.on('error', (err) => {
    logger.error('[Index] Error de WebSocket:', err.message);
  });

  websocket.on('close', () => {
    logger.warn('[Index] WebSocket cerrado.');
  });
}

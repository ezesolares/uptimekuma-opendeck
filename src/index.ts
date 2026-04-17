import { WebSocket } from 'ws'; // En Node.js, para interactuar con StreamDeck/OpenDeck
import { UptimeKumaPlugin, PluginSettings } from './plugin';

import { logger } from './logger';

// Argumentos pasados por OpenDeck al plugin
const args = process.argv.slice(2);
let port = '';
let pluginUUID = '';
let registerEvent = '';
let info = '';

for (let i = 0; i < args.length; i++) {
  if (args[i] === '-port') port = args[++i];
  else if (args[i] === '-pluginUUID') pluginUUID = args[++i];
  else if (args[i] === '-registerEvent') registerEvent = args[++i];
  else if (args[i] === '-info') info = args[++i];
}

logger.info(`Iniciando plugin. UUID: ${pluginUUID}, Puerto: ${port}`);

const instances: { [context: string]: UptimeKumaPlugin } = {};
let websocket: WebSocket | null = null;

if (port && pluginUUID && registerEvent) {
  websocket = new WebSocket(`ws://127.0.0.1:${port}`);

  websocket.on('open', () => {
    logger.info('WebSocket conectado a OpenDeck.');
    // Registrar el plugin
    websocket?.send(JSON.stringify({
      event: registerEvent,
      uuid: pluginUUID
    }));
  });

  websocket.on('message', (data: string) => {
    logger.debug(`[Plugin] RAW MSG: ${data}`);
    const json = JSON.parse(data);
    const event = json.event;
    const context = json.context;

    logger.info(`[Plugin] Mensaje recibido: ${event} para el contexto: ${context}`, json);

    if (event === 'willAppear') {
      const settings = json.payload.settings as PluginSettings;
      // Inicializar instancia si no existe
      if (!instances[context]) {
        const instance = new UptimeKumaPlugin(settings, (state, title) => {
        // Enviar evento stateChange a OpenDeck
        if (websocket && websocket.readyState === WebSocket.OPEN) {
          logger.info(`[Plugin] Enviando stateChange: ${state} y title: ${title} para el contexto: ${context}`);
          websocket.send(JSON.stringify({
            event: 'setState',
            context: context,
            payload: { state: state }
          }));
          
          if (title !== undefined) {
             websocket.send(JSON.stringify({
               event: 'setTitle',
               context: context,
               payload: { title: title, target: 0 /* 0=ambos, 1=hardware, 2=software */ }
             }));
          }
        }
      });
      
      // Auto-enviar la lista tan pronto la reciba de socket.io
      (instance as any).onMonitorListUpdate = (mList: any) => {
        if (websocket && websocket.readyState === WebSocket.OPEN) {
          websocket.send(JSON.stringify({
            event: 'sendToPropertyInspector',
            context: context,
            payload: {
              command: 'MONITORS_LIST',
              monitors: mList
            }
          }));
        }
      };

      instances[context] = instance;
      instance.connect();
      } else {
        instances[context].updateSettings(settings);
      }
    } else if (event === 'willDisappear') {
      if (instances[context]) {
        instances[context].disconnect();
        delete instances[context];
      }
    } else if (event === 'didReceiveSettings') {
      const settings = json.payload.settings as PluginSettings;
      logger.info(`[Plugin] didReceiveSettings para el contexto: ${context}`, settings);
      if (instances[context]) {
        instances[context].updateSettings(settings);
      }
    } else if (event === 'sendToPlugin') {
      const payload = json.payload;
      if (payload && payload.command === 'GET_MONITORS') {
        logger.info(`[Plugin] Petición GET_MONITORS de UI. Contexto: ${context}`);
        
        if (instances[context]) {
          const mList = instances[context].getMonitors();
          logger.info(`[Plugin] Enviando ${Object.keys(mList).length} monitores respondiendo a UI.`);
          
          if (websocket && websocket.readyState === WebSocket.OPEN) {
            websocket.send(JSON.stringify({
              event: 'sendToPropertyInspector',
              context: context,
              payload: {
                command: 'MONITORS_LIST',
                monitors: mList
              }
            }));
          }
        } else {
          logger.warn(`[Plugin] Contexto no encontrado en instancias: ${context}`);
        }
      }
    }
  });
}

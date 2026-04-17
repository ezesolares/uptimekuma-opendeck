import * as fs from 'fs';
import * as path from 'path';

const logFile = path.join(__dirname, '..', 'debug.log');
const homeLog = path.join(process.env.HOME || '', 'uptimekuma-opendeck.log');

export function logMessage(level: 'INFO' | 'WARN' | 'ERROR', message: string, ...args: any[]) {
    const timestamp = new Date().toISOString();
    const formattedArgs = args.length ? ' ' + args.map(a => typeof a === 'object' ? JSON.stringify(a) : a).join(' ') : '';
    const logLine = `[${timestamp}] [${level}] ${message}${formattedArgs}\n`;
    
    // Escribir al archivo del plugin
    try {
        fs.appendFileSync(logFile, logLine);
    } catch (e) {}

    // Escribir a un log centralizado en el HOME para fácil acceso del usuario
    try {
        fs.appendFileSync(homeLog, logLine);
    } catch (e) {}
    
    // También a la consola por si OpenDeck lo captura
    if (level === 'ERROR') {
        console.error(logLine.trim());
    } else if (level === 'WARN') {
        console.warn(logLine.trim());
    } else {
        console.log(logLine.trim());
    }
}

export const logger = {
    info: (msg: string, ...args: any[]) => logMessage('INFO', msg, ...args),
    warn: (msg: string, ...args: any[]) => logMessage('WARN', msg, ...args),
    error: (msg: string, ...args: any[]) => logMessage('ERROR', msg, ...args),
    debug: (msg: string, ...args: any[]) => logMessage('INFO', `[DEBUG] ${msg}`, ...args),
};

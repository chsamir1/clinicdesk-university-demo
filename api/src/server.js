import { createApp } from './app.js';
import { startWhatsAppDemoAI } from './services/whatsappDemoAI.js';
import { startWebsiteDemoAI } from './services/websiteDemoAI.js';
import { startMissedAppointments } from './services/missedAppointments.js';
import { assertRequiredEnv, env } from './config/env.js';
import { connectDb } from './config/db.js';
import { log } from './middleware/requestLog.js';

assertRequiredEnv();

const app = createApp();

connectDb(env.mongoUri, env.dbName)
  .then(() => log('info', { msg: 'database connected', db: env.dbName }))
  .catch((err) => log('error', { msg: 'database connection failed', error: err.message }));

startMissedAppointments();
log('info', {msg:'Website demo AI worker', enabled:startWebsiteDemoAI()});
const aiEnabled = startWhatsAppDemoAI();
log('info', {msg:'WhatsApp demo AI worker', enabled:aiEnabled});
const server = app.listen(env.port, () => {
  log('info', { msg: 'ClinicDesk API listening', port: env.port, env: env.nodeEnv });
});

function shutdown(signal) {
  log('info', { msg: 'shutting down', signal });
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

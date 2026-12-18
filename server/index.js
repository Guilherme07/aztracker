import { createApp } from './app.js';
import { loadConfig } from './config.js';

const port = Number(process.env.PORT) || 4310;
// Loopback only: the app acts with your Azure DevOps permissions. Inside Docker,
// HOST is 0.0.0.0 and compose publishes the port on 127.0.0.1 only.
const host = process.env.HOST || '127.0.0.1';
createApp(loadConfig).listen(port, host, () => console.log(`AzTracker is running at http://localhost:${port}`));

import { createApp } from './app.js';
import { loadConfig } from './config.js';

const port = Number(process.env.PORT) || 4310;
// Loopback only: the app acts with your Azure DevOps permissions.
createApp(loadConfig).listen(port, '127.0.0.1', () => console.log(`AzTracker is running at http://localhost:${port}`));

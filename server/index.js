import { config } from './config.js';
import { createApp } from './app.js';
import { loadSettings, watchSettings } from './services/settings.js';

await loadSettings({ force: true });
watchSettings();

const app = createApp();
app.listen(config.port, () => console.log(`Server running on ${config.appUrl} (port ${config.port}, ${config.env})`));

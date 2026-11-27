import { config } from './config.js';
import { createApp } from './app.js';

const app = createApp();
app.listen(config.port, () => console.log(`Server running on ${config.appUrl} (port ${config.port}, ${config.env})`));

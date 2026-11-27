import path from 'node:path';
import { db } from '../server/db.js';
import { ROOT } from '../server/config.js';

const [batch, files] = await db.migrate.latest({
  directory: path.join(ROOT, 'db/migrations'),
  loadExtensions: ['.js'],
});
console.log(files.length ? `Batch ${batch}: ${files.join(', ')}` : 'Already up to date');
await db.destroy();

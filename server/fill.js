import {pool} from './db.js';
import {initializeBudget} from './budget.js';
import {initializeCache,fillBatch} from './cache.js';

try {
  await initializeBudget();
  await initializeCache(pool);
  console.log('New validated lines:',await fillBatch(pool));
} catch {
  console.error('Cache fill failed. Check configuration, provider status and quota.');
  process.exitCode=1;
} finally { await pool.end(); }

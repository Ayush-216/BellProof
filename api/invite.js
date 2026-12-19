import 'dotenv/config';
import { openStore } from './database/store.js';
const store = openStore(process.env.DATABASE_PATH);
try {
  console.log('Single-use admin invitation (15 minutes):', store.accounts.invite());
} finally {
  store.close();
}

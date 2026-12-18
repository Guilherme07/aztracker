// Runs the app against sample data, with no Azure DevOps account needed.
import { createApp } from '../server/app.js';
import { parseConfig } from '../server/config.js';
import { createFakeAdo, GOOD_PAT } from './fake-ado.js';

const ado = createFakeAdo().listen(0, '127.0.0.1', () => {
  const config = { ADO_ORG_URL: `http://127.0.0.1:${ado.address().port}/sample-org`, ADO_PAT: GOOD_PAT };
  createApp(async () => parseConfig(config)).listen(4311, '127.0.0.1', () => console.log('Demo is running at http://localhost:4311'));
});

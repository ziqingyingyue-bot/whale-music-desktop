'use strict';
const path = require('path');
const os = require('os');
process.env.WHALE_STABLE_DIR = path.join(os.tmpdir(), 'whale-verify');
const s = require('../app/server.js');
(async () => {
  const p = await s.start(0);
  const port = typeof p === 'object' ? p.port : p;
  const r = await (await fetch('http://127.0.0.1:' + port + '/api/resolve?id=32507038&source=auto')).json();
  console.log(JSON.stringify(r, null, 1));
  process.exit(0);
})();

const fs = require('fs');
const P = 'C:\\Users\\user\\Desktop\\whale-music-port\\shots\\probe.log';
const w = (m) => { try { fs.appendFileSync(P, m + '\n'); } catch {} };
w('js entered; runAsNode=' + process.env.ELECTRON_RUN_AS_NODE + '; electron=' + process.versions.electron + '; node=' + process.versions.node);
const { app } = require('electron');
w('electron required; app=' + typeof app);
w('lock=' + app.requestSingleInstanceLock());
app.whenReady().then(() => { w('ready!'); app.quit(); });
setTimeout(() => w('still alive after 4s'), 4000);

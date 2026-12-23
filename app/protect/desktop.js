'use strict';
/*
 * 给桌面版构建加两件事：
 *   1) asar 打包：resources/app → resources/app.asar（pet/ 与 assets/ 解包）
 *   2) Electron fuses：禁用 RunAsNode / NODE_OPTIONS / --inspect，只从 asar 加载
 *
 * 用法：由 build-dist.js 在写启动说明之前调用
 *   const hardenDesktop = require('./protect/desktop');
 *   await hardenDesktop({ appDir: APP_DIR, resDir: RES, log: console.log });
 */
const fs = require('fs');
const path = require('path');

const FUSE = {
  RunAsNode: 'RunAsNode',
  EnableNodeOptionsEnvironmentVariable: 'EnableNodeOptionsEnvironmentVariable',
  EnableNodeCliInspectArguments: 'EnableNodeCliInspectArguments',
  OnlyLoadAppFromAsar: 'OnlyLoadAppFromAsar',
  EnableEmbeddedAsarIntegrityValidation: 'EnableEmbeddedAsarIntegrityValidation',
};

/**
 * @param {{appDir:string, resDir:string, exeName?:string, log?:(m:string)=>void, fuses?:boolean}} opts
 */
async function hardenDesktop(opts) {
  const log = opts.log || (() => {});
  const appDir = opts.appDir;
  const resDir = opts.resDir; // <appDir>\resources\app
  const exeName = opts.exeName || 'WhaleMusic.exe';
  const doFuses = opts.fuses !== false;

  const asar = require('@electron/asar');
  const asarPath = path.join(path.dirname(resDir), 'app.asar');
  const unpackedDir = path.join(path.dirname(resDir), 'app.asar.unpacked');

  /* ---------- 1) asar ---------- */
  fs.rmSync(asarPath, { force: true });
  fs.rmSync(unpackedDir, { recursive: true, force: true });

  const t0 = Date.now();
  await asar.createPackageWithOptions(resDir, asarPath, {
    // 这两个目录里有需要被外部程序读取的文件：
    //   pet/     → PowerShell 执行 pet.ps1
    //   assets/  → pet.ps1 按相对路径取图片
    unpackDir: '{pet,assets}',
  });
  log('  ✓ asar ' + (fs.statSync(asarPath).size / 1048576).toFixed(1) + 'MB  ' + (Date.now() - t0) + 'ms');

  // 打包后删掉散文件，只留 asar（否则 OnlyLoadAppFromAsar 仍可用，但也失去意义）
  fs.rmSync(resDir, { recursive: true, force: true });

  if (fs.existsSync(unpackedDir)) {
    const files = fs.readdirSync(unpackedDir);
    log('  ✓ 解包目录：' + files.join(', '));
  }

  /* ---------- 2) fuses ---------- */
  if (!doFuses) {
    log('  · SKIP_FUSES=1，跳过 fuses');
    return;
  }

  const exePath = path.join(appDir, exeName);
  if (!fs.existsSync(exePath)) {
    log('  ✗ 找不到 ' + exePath + '，跳过 fuses');
    return;
  }

  const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

  // 注意：EnableEmbeddedAsarIntegrityValidation 需要打包器写入完整性头，
  // 我们手工拼包没有那一步，开了会启动失败，所以保持关闭。
  const config = {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false,
  };

  const t1 = Date.now();
  await flipFuses(exePath, config);
  log('  ✓ fuses 已翻转  ' + (Date.now() - t1) + 'ms');
}

module.exports = { hardenDesktop, FUSE };

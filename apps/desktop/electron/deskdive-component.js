import {existsSync} from 'node:fs';
import {spawn} from 'node:child_process';
import path from 'node:path';
import {ProtocolError} from '@personal-agent/contracts';
import {DESKDIVE_UPSTREAM} from '@personal-agent/windows-client';
import {computerControlFailure} from './computer-control-errors.js';

export const DESKDIVE_VERSION = DESKDIVE_UPSTREAM.version;

export function developmentDeskDiveDir(electronDir) {
  return path.resolve(electronDir, '../.cache/deskdive', `v${DESKDIVE_VERSION}`);
}

export function locateDeskDiveExecutable({electronDir, packaged = false, resourcesPath, env = process.env, fileExists = existsSync} = {}) {
  const candidates = [];
  if (typeof env?.PA_DESKDIVE_PATH === 'string' && env.PA_DESKDIVE_PATH.trim()) {
    candidates.push(path.resolve(env.PA_DESKDIVE_PATH.trim()));
  }
  if (packaged && typeof resourcesPath === 'string' && resourcesPath) {
    candidates.push(path.join(resourcesPath, 'native-tools', 'deskdive', 'deskdive.exe'));
  }
  if (electronDir) {
    candidates.push(path.join(developmentDeskDiveDir(electronDir), 'deskdive.exe'));
  }
  if (typeof env?.LOCALAPPDATA === 'string' && env.LOCALAPPDATA) {
    candidates.push(path.join(env.LOCALAPPDATA, 'DeskDive', 'bin', 'deskdive.exe'));
  }
  for (const candidate of candidates) {
    if (fileExists(candidate)) return candidate;
  }
  return undefined;
}

/** Downloads and SHA-256-verifies pinned DeskDive v0.4.1 in dev checkouts; packaged builds never download at runtime. */
export async function prepareDeskDiveComponent(
  {electronDir, packaged = false, resourcesPath, signal, deadline},
  {spawnProcess = spawn, fileExists = existsSync, platform = process.platform, now = Date.now} = {},
) {
  if (platform !== 'win32') {
    throw new ProtocolError('UNSUPPORTED_CAPABILITY', 'DeskDive 引擎当前仅支持 Windows');
  }
  const existing = locateDeskDiveExecutable({electronDir, packaged, resourcesPath, fileExists});
  if (existing) return existing;
  if (signal?.aborted) throw new ProtocolError('CANCELLED', 'DeskDive 准备已取消');
  const remaining = Date.parse(deadline) - now();
  if (!(remaining > 0)) throw new ProtocolError('TIMEOUT', 'DeskDive 准备已超时');
  if (packaged) {
    throw new ProtocolError('UNSUPPORTED_CAPABILITY', '安装包未内置 DeskDive，请手动安装后再启动');
  }
  const script = path.resolve(electronDir, '../scripts/prepare-deskdive.mjs');
  if (!fileExists(script)) {
    throw new ProtocolError('UNSUPPORTED_CAPABILITY', '开发目录缺少 DeskDive 准备脚本');
  }
  await new Promise((resolve, reject) => {
    let settled = false;
    const child = spawnProcess(process.execPath, [script], {
      cwd: path.resolve(electronDir, '..'),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr?.on('data', chunk => {
      if (stderr.length < 2048) stderr += String(chunk);
    });
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      error ? reject(error) : resolve();
    };
    const onAbort = () => {
      try { child.kill(); } catch {}
      finish(new ProtocolError('CANCELLED', 'DeskDive 准备已取消'));
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      finish(new ProtocolError('TIMEOUT', 'DeskDive 下载校验超时'));
    }, Math.min(remaining, 120_000));
    signal?.addEventListener('abort', onAbort, {once: true});
    child.once('error', error => finish(new ProtocolError('EXTERNAL_FAILURE', computerControlFailure(error, 'deskdive.prepare').message)));
    child.once('close', code => {
      if (code === 0) finish();
      else finish(new ProtocolError('EXTERNAL_FAILURE', computerControlFailure({message: stderr || `exit=${code}`}, 'deskdive.prepare').message));
    });
  });
  const prepared = locateDeskDiveExecutable({electronDir, packaged: false, fileExists});
  if (!prepared) throw new ProtocolError('EXTERNAL_FAILURE', 'DeskDive 准备完成但未找到可执行文件');
  return prepared;
}

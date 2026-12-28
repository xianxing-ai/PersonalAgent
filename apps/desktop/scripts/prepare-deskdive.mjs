import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {DESKDIVE_UPSTREAM} from '@personal-agent/windows-client';
import {developmentDeskDiveDir, locateDeskDiveExecutable} from '../electron/deskdive-component.js';

const electronDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../electron');
if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('当前 DeskDive 自动准备脚本仅支持 Windows x64。');
}

const existing = locateDeskDiveExecutable({electronDir, packaged: false});
if (existing && !process.argv.includes('--force')) {
  console.info(`DeskDive v${DESKDIVE_UPSTREAM.version} 已就绪：${existing}`);
  process.exit(0);
}

const targetDir = developmentDeskDiveDir(electronDir);
const archivePath = path.join(targetDir, DESKDIVE_UPSTREAM.windowsArchive);
await mkdir(targetDir, {recursive: true});

console.info(`正在下载 pinned 开源 Skydive 替代引擎 lymvista/DeskDive v${DESKDIVE_UPSTREAM.version}...`);
const response = await fetch(DESKDIVE_UPSTREAM.windowsArchiveUrl, {redirect: 'follow'});
if (!response.ok) {
  throw new Error(`下载 DeskDive 失败：HTTP ${response.status}`);
}
const archiveBytes = Buffer.from(await response.arrayBuffer());
const actualSha256 = createHash('sha256').update(archiveBytes).digest('hex');
if (actualSha256 !== DESKDIVE_UPSTREAM.windowsArchiveSha256) {
  throw new Error(`DeskDive 压缩包 SHA-256 校验失败：期望 ${DESKDIVE_UPSTREAM.windowsArchiveSha256}，实际 ${actualSha256}`);
}

await writeFile(archivePath, archiveBytes);
try {
  const tarExe = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const expand = spawnSync(tarExe, ['-xf', archivePath, '-C', targetDir], {stdio: 'inherit', windowsHide: true});
  if (expand.error) throw expand.error;
  if (expand.status !== 0) throw new Error(`解压 DeskDive 失败（exit=${expand.status}）`);
} finally {
  await rm(archivePath, {force: true}).catch(() => {});
}

const binaryPath = path.join(targetDir, 'deskdive.exe');
if (!existsSync(binaryPath)) {
  throw new Error('解压完成后未找到 deskdive.exe。');
}
console.info(`DeskDive v${DESKDIVE_UPSTREAM.version}（SHA-256 已核验）已就绪：${binaryPath}`);

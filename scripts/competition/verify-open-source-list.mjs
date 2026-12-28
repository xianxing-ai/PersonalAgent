#!/usr/bin/env node
// 校验 docs/competition/OPEN_SOURCE_LIST.md 与仓库实际第三方依赖一致：
// 1) 工作区内每个第三方直接依赖（非 @personal-agent/*）都必须登记在清单中；
// 2) 清单登记的每个依赖都必须存在于 package-lock.json（node_modules/<name>）；
// 3) 清单行上的版本必须与 lock 安装版本一致（允许 major.minor.x 前缀写法）。
// 用法：node scripts/competition/verify-open-source-list.mjs [repoRoot]
//       （node --test tests/contracts/open-source-list.test.mjs 亦调用本模块）

import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve, relative, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUR_SCOPE = '@personal-agent/';

function listPackageJsonFiles(root, dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) listPackageJsonFiles(root, full, out);
    else if (entry.name === 'package.json') out.push(full);
  }
  return out;
}

/** 扫描全部工作区 package.json，返回 { name -> Set<range> }（仅第三方直接依赖）。 */
export function collectThirdPartyDirectDeps(repoRoot, owners = new Map()) {
  const deps = new Map();
  const roots = [join(repoRoot, 'packages'), join(repoRoot, 'apps')];
  for (const r of roots) {
    const files = listPackageJsonFiles(repoRoot, r);
    for (const file of files) {
      const pkg = JSON.parse(readFileSync(file, 'utf8'));
      for (const section of ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies']) {
        for (const [name, range] of Object.entries(pkg[section] ?? {})) {
          if (name.startsWith(OUR_SCOPE)) continue;
          if (!deps.has(name)) deps.set(name, new Set());
          deps.get(name).add(String(range));
          if (!owners.has(name)) owners.set(name, new Set());
          owners.get(name).add(relative(repoRoot, dirname(file)).replaceAll('\\', '/'));
        }
      }
    }
  }
  // 根 package.json 也可能声明第三方依赖
  const rootPkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
  for (const section of ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies']) {
    for (const [name, range] of Object.entries(rootPkg[section] ?? {})) {
      if (name.startsWith(OUR_SCOPE)) continue;
      if (!deps.has(name)) deps.set(name, new Set());
      deps.get(name).add(String(range));
      if (!owners.has(name)) owners.set(name, new Set());
      owners.get(name).add('');
    }
  }
  return deps;
}

// 严格的 npm 包名匹配：前后边界不能是单词字符/./@/，避免 "TypeScript" 内嵌出 "ypeScript" 这类误报。
const NPM_NAME_RE = /(?<![\w.@/-])@[a-z0-9][\w.-]*\/[a-z0-9][\w.-]*(?![\w.@/-])|(?<![\w.@/-])[a-z][\w.-]*(?![\w.@/-])/g;

/** 解析清单 markdown 表格行，返回 [{ name, row }]；跳过表头与分隔行。
 *  每行组件名列只包含一个 npm 包名，版本列仅对应该包。
 *  传入 knownNames（如 lock 中的包名集合）时，只保留其中的名字，滤掉 "engines" 这类普通词。 */
export function parseListedPackages(docText, knownNames = null) {
  const listed = [];
  for (const rawLine of docText.split('\n')) {
    const line = rawLine.trim();
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').map((c) => c.trim());
    // cells[0] 为空（行首竖线），组件名在 cells[1]，版本在 cells[2]
    const nameCell = cells[1] ?? '';
    const verCell = cells[2] ?? '';
    if (!nameCell || /^[-—:]*$/.test(nameCell.replace(/\s/g, ''))) continue;
    if (/^组件$/i.test(nameCell)) continue;
    const names = (nameCell.match(NPM_NAME_RE) ?? []).filter((n) =>
      n === nameCell && (knownNames ? knownNames.has(n) : true),
    );
    for (const name of names) listed.push({ name, versionText: verCell, row: line });
  }
  return listed;
}

function versionMentioned(versionText, installed) {
  if (versionText === installed) return true;
  // 允许 8.18.x 这种前缀写法
  const parts = installed.split('.');
  if (parts.length >= 2) return versionText === `${parts[0]}.${parts[1]}.x`;
  return false;
}

/**
 * 主校验。返回 { ok, errors, warnings, scanned, listed }。
 * errors 非空 = 清单与仓库不一致；warnings 只提示不影响判定。
 */
export function verifyOpenSourceList(repoRoot) {
  const errors = [];
  const warnings = [];
  const docPath = join(repoRoot, 'docs', 'competition', 'OPEN_SOURCE_LIST.md');
  const docText = readFileSync(docPath, 'utf8');
  const lock = JSON.parse(readFileSync(join(repoRoot, 'package-lock.json'), 'utf8'));

  const owners = new Map();
  const directDeps = collectThirdPartyDirectDeps(repoRoot, owners);
  const listed = parseListedPackages(docText);
  const listedByName = new Map();
  for (const item of listed) {
    if (!listedByName.has(item.name)) listedByName.set(item.name, []);
    listedByName.get(item.name).push(item);
  }

  const installedByDirectName = new Map();

  // 1) 每个第三方直接依赖必须登记
  for (const [name] of directDeps) {
    if (!listedByName.has(name)) {
      errors.push(`第三方直接依赖 ${name} 未登记进 OPEN_SOURCE_LIST.md`);
      continue;
    }
    // 查找每个声明者实际解析到的最近安装位置，避免把其他包的传递依赖算作直接依赖。
    for (const owner of owners.get(name)) {
      let dir = owner;
      let lockEntry;
      do {
        lockEntry = lock.packages?.[`${dir ? `${dir}/` : ''}node_modules/${name}`];
        if (lockEntry || !dir) break;
        const parent = posix.dirname(dir);
        dir = parent === '.' ? '' : parent;
      } while (true);
      if (!lockEntry) {
        errors.push(`直接依赖 ${name}（${owner || '.'}）在 package-lock.json 中没有可解析的安装位置`);
        continue;
      }
      const installed = typeof lockEntry.version === 'string' ? lockEntry.version : '';
      if (!installed) {
        errors.push(`直接依赖 ${name}（${owner || '.'}）在 package-lock.json 中没有有效的安装版本`);
        continue;
      }
      if (!installedByDirectName.has(name)) installedByDirectName.set(name, new Set());
      installedByDirectName.get(name).add(installed);
      const rows = listedByName.get(name);
      if (!rows.some((r) => versionMentioned(r.versionText, installed))) {
        errors.push(`${name}（${owner || '.'}）清单版本（${rows.map((r) => r.versionText).join('; ')}）与 lock 安装版本 ${installed} 不一致`);
      }
    }
  }

  // 2) 校验每行，不能让另一条正确的版本掩盖无效记录。
  const lockVersionsByName = new Map();
  for (const [location, entry] of Object.entries(lock.packages ?? {})) {
    const name = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/.exec(location)?.[1];
    if (!name || typeof entry?.version !== 'string' || !entry.version) continue;
    if (!lockVersionsByName.has(name)) lockVersionsByName.set(name, new Set());
    lockVersionsByName.get(name).add(entry.version);
  }
  for (const [name, rows] of listedByName) {
    const isDirect = directDeps.has(name);
    const versions = (isDirect ? installedByDirectName : lockVersionsByName).get(name);
    if (!isDirect && versions) warnings.push(`清单登记了 ${name}，但工作区 package.json 未直接依赖它`);
    // 直接依赖缺失安装位置时已逐声明者报告。
    if (isDirect && !versions) continue;
    for (const row of rows) {
      if (!versions) errors.push(`${name} 清单条目在 package-lock.json 中没有有效的安装版本`);
      else if (![...versions].some((installed) => versionMentioned(row.versionText, installed))) {
        // 单行直依赖的错版已在声明者循环报告。
        if (isDirect && rows.length === 1) continue;
        const message = `${name} 清单行版本 ${row.versionText || '(空)'} 与 lock 安装版本 ${[...versions].join('; ')} 不一致`;
        errors.push(message);
      }
    }
  }

  return { ok: errors.length === 0, errors, warnings, scanned: directDeps.size, listed: listed.length };
}

export function main(argv) {
  const here = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(argv[2] ?? join(here, '..', '..'));
  const result = verifyOpenSourceList(repoRoot);
  for (const e of result.errors) console.error(`[open-source-list] ERROR: ${e}`);
  for (const w of result.warnings) console.warn(`[open-source-list] WARN: ${w}`);
  console.log(
    `[open-source-list] 第三方直接依赖 ${result.scanned} 个，清单登记条目 ${result.listed} 条，校验${result.ok ? '通过' : '未通过'}`,
  );
  return result.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv));
}

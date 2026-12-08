#!/usr/bin/env node
/**
 * CakeGrowth 联盟推广数据 → data/affiliates.json
 *
 * 通道：POST /auth/login 拿 data.userInfo.accessToken →
 *       POST /project/join/list 分页拿「我已合作的项目」（每个项目自带 linkList 推广短链）→
 *       合并写回 data/affiliates.json。
 * CI 的 cron 每 3 小时跑一次（.github/workflows/update-and-deploy.yml），不需要本机开机；
 * 首页「精选专题」由 build.mjs 从 affiliates.json 渲染，有 affiliateUrl 的条目自动标「联盟链接」。
 *
 * 凭据优先级：
 *   CAKEGROWTH_TOKEN          accessToken（可选；避免 CI 境外 IP 登录触发验证码）
 *   CAKEGROWTH_EMAIL/PASSWORD 自动登录（推荐，token 过期也能自愈）
 * 都没配时静默跳过（exit 0），不影响站点正常构建部署。
 *
 * 人工维护：data/affiliate-overrides.json（可选），按 cakeId 覆盖
 *   { "lw37eq37k4": { "name": "熊猫简历", "description": "...", "enabled": false } }
 * 已存在条目的中文名/分类/描述/tasks 不会被自动改写，只更新推广链接、官网与上下架状态。
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.cakegrowth.cn/v1';
const OSS = 'https://oss.cakegrowth.cn/';
const DATA = path.join(ROOT, 'data/affiliates.json');
const OVERRIDES = path.join(ROOT, 'data/affiliate-overrides.json');
const MAX_DESC = 58;

const env = process.env;

/** 自己读 .env：不用 node --env-file-if-exists（低版本 Node 不支持，CI 里也用不到）。
 *  已由 CI 注入的环境变量优先，.env 只补缺。 */
function loadDotEnv() {
  const file = path.join(ROOT, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || env[m[1]] !== undefined) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    env[m[1]] = v;
  }
}
loadDotEnv();

const EMAIL = env.CAKEGROWTH_EMAIL;
const PASSWORD = env.CAKEGROWTH_PASSWORD;
let TOKEN = env.CAKEGROWTH_TOKEN;

if (!TOKEN && !(EMAIL && PASSWORD)) {
  console.log('[affiliates] 未配置 CAKEGROWTH_TOKEN / CAKEGROWTH_EMAIL+PASSWORD，跳过同步');
  process.exit(0);
}

async function post(endpoint, body, token) {
  const res = await fetch(API + endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      lang: 'zh',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new Error(`${endpoint}: HTTP ${res.status} 非 JSON 响应: ${text.slice(0, 200)}`); }
  if (!res.ok || (json.code != null && json.code !== 0)) {
    throw new Error(`${endpoint}: HTTP ${res.status} code=${json.code} ${json.message || ''}`);
  }
  return json.data ?? json;
}

async function login(force = false) {
  if (TOKEN && !force) return TOKEN;
  if (!(EMAIL && PASSWORD)) throw new Error('token 失效且未配置 CAKEGROWTH_EMAIL/PASSWORD');
  const data = await post('/auth/login', { username: EMAIL, password: PASSWORD });
  TOKEN = data?.userInfo?.accessToken || data?.token;
  if (!TOKEN) throw new Error('登录成功但响应里没有 accessToken（接口结构可能变了）');
  return TOKEN;
}

/** /project/join/list 分页：data.{list,total,size} */
async function joinedProjects(token) {
  const out = [];
  for (let page = 1; page <= 20; page++) {
    const data = await post('/project/join/list', { page, pageSize: 50 }, token);
    const chunk = Array.isArray(data?.list) ? data.list : [];
    out.push(...chunk);
    const total = Number(data?.total ?? 0);
    if (!chunk.length || (total && out.length >= total)) break;
  }
  return out;
}

const httpsOnly = (v) => {
  const s = String(v ?? '').trim();
  if (!/^https:\/\/[^/\s]+/.test(s)) return null;
  try { const u = new URL(s); return !u.username && !u.password ? u.href : null; } catch { return null; }
};
const normUrl = (v) => (httpsOnly(v) || '').replace(/\/+$/, '').toLowerCase();
const clip = (s, max = MAX_DESC) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(t);
  return chars.length <= max ? t : chars.slice(0, max - 1).join('').replace(/[，、,；;\s]+$/, '') + '…';
};

/** 项目 → 站内推广条目所需字段 */
function normalize(p) {
  const prod = p.productInfo || {};
  const link = (p.linkList || []).find((l) => l.status === 1 && l.participationStatus === 1 && httpsOnly(l.url))
    || (p.linkList || []).find((l) => httpsOnly(l.url));
  const affiliateUrl = httpsOnly(link?.url);
  const officialUrl = httpsOnly(prod.homeUrl) || httpsOnly(p.companyInfo?.website) || 'https://cakegrowth.cn/';
  const name = String(prod.name || p.name || p.id || '').trim();
  const category = String(prod.categoryInfo?.[0]?.name || 'AI 工具').trim();
  const active = p.status === 1 && p.projectStatus === 1 && p.displayStatus === 'normal' && Boolean(affiliateUrl);
  // 联盟 productInfo.cover 是 16:9 大图（实测 2732×1534 / 1671×941），
  // 正好沿用首页 .project-shot 的 16/9 图位；缺图时由首字母色块兜底。
  const coverPath = String(prod.cover || '').trim().replace(/^\/+/, '');
  const coverUrl = coverPath ? httpsOnly(OSS + coverPath) : null;
  return {
    cakeId: String(p.id || ''),
    name,
    category,
    description: clip(prod.summary) || `${name}的官方入口。`,
    officialUrl,
    affiliateUrl,
    coverUrl,
    enabled: active,
  };
}

async function main() {
  const startedWithToken = Boolean(env.CAKEGROWTH_TOKEN);
  let token = await login();
  let projects;
  try {
    projects = await joinedProjects(token);
  } catch (e) {
    if (!startedWithToken) throw e;
    // token 过期/被吊销 → 用邮箱密码重新登录，定时任务无需人工干预
    console.warn(`[affiliates] token 不可用（${e.message}），改用邮箱密码重新登录`);
    token = await login(true);
    projects = await joinedProjects(token);
  }
  if (!projects.length) {
    console.log('[affiliates] 联盟未返回已合作项目，保留现有配置不动');
    return;
  }

  const current = JSON.parse(readFileSync(DATA, 'utf8'));
  const overrides = existsSync(OVERRIDES) ? JSON.parse(readFileSync(OVERRIDES, 'utf8')) : {};
  const byCakeId = new Map(current.filter((e) => e.cakeId).map((e) => [String(e.cakeId), e]));
  const usedIds = new Set(current.map((e) => e.id));
  const seen = new Set();
  let added = 0, updated = 0, disabled = 0;

  for (const p of projects) {
    const item = normalize(p);
    if (!item.cakeId || !item.name) continue;
    seen.add(item.cakeId);
    const manual = overrides[item.cakeId] || {};

    let entry = byCakeId.get(item.cakeId);
    if (!entry) {
      // 兼容此前手工写入的条目：按名字或官网匹配，避免生成重复卡片
      entry = current.find((e) => e.name === item.name || (normUrl(e.officialUrl) && normUrl(e.officialUrl) === normUrl(item.officialUrl)));
      if (entry) { entry.cakeId = item.cakeId; updated++; }
    }
    if (!entry) {
      let id = `cake-${item.cakeId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      let i = 2;
      while (usedIds.has(id)) id = `cake-${item.cakeId.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${i++}`;
      usedIds.add(id);
      entry = {
        id,
        cakeId: item.cakeId,
        enabled: true,
        locale: 'zh',
        name: item.name,
        category: item.category,
        description: item.description,
        officialUrl: item.officialUrl,
        affiliateUrl: null,
        coverUrl: item.coverUrl,
      };
      current.push(entry);
      byCakeId.set(item.cakeId, entry);
      added++;
    }
    for (const [k, v] of Object.entries(manual)) entry[k] = v;
    if (entry.affiliateUrl !== item.affiliateUrl) { entry.affiliateUrl = item.affiliateUrl; updated++; }
    if (!manual.officialUrl && entry.officialUrl !== item.officialUrl) { entry.officialUrl = item.officialUrl; updated++; }
    if (!manual.coverUrl && (item.coverUrl || entry.coverUrl) && entry.coverUrl !== item.coverUrl) { entry.coverUrl = item.coverUrl; updated++; }
    const shouldEnable = manual.enabled ?? item.enabled;
    if (entry.enabled !== shouldEnable) { entry.enabled = shouldEnable; updated++; }
  }

  // 联盟下架 / 不再合作：停用，但保留条目与人工文案，方便日后恢复
  for (const e of current) {
    if (e.cakeId && !seen.has(String(e.cakeId)) && e.enabled) { e.enabled = false; disabled++; }
  }

  const text = JSON.stringify(current, null, 2) + '\n';
  if (text !== readFileSync(DATA, 'utf8')) writeFileSync(DATA, text);
  console.log(`[affiliates] 已合作项目 ${projects.length}，有效推广链接 ${projects.filter((p) => normalize(p).affiliateUrl).length}；新增 ${added}，更新 ${updated}，停用 ${disabled}`);
}

main().catch((e) => { console.error('[affiliates] 同步失败：', e.message); process.exit(1); });

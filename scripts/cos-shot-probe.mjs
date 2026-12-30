import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, statSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The production site already publishes this data-bucket endpoint in app.js.
const host = "indie-maker-data-1300618702.cos.ap-guangzhou.myqcloud.com";
const limit = 3 * 1024 ** 2;
const manifest = JSON.parse(readFileSync(new URL("./cos-shot-probe.json", import.meta.url), "utf8"));
const shotFile = (path) => new URL(`../${path}`, import.meta.url);
const sha256 = (body) => createHash("sha256").update(body).digest("hex");
const isWebP = (body) => body.length >= 12 && body.toString("ascii", 0, 4) === "RIFF" && body.toString("ascii", 8, 12) === "WEBP";
assert.equal(manifest.release_commit, "3eefebb");
assert.equal(manifest.limit_bytes, limit);
assert.equal(manifest.files.length, 182);
assert.equal(manifest.cos_samples.length, 24);

function verifyFiles(entries) {
  const seen = new Set();
  let total = 0;
  for (const entry of entries) {
    assert.match(entry.path, /^shots\/[a-z0-9_-]+\.webp$/i);
    assert.ok(!seen.has(entry.path), `Duplicate file: ${entry.path}`);
    seen.add(entry.path);
    const body = readFileSync(shotFile(entry.path));
    assert.ok(isWebP(body), `Not WebP: ${entry.path}`);
    assert.equal(body.length, entry.bytes, `Wrong size: ${entry.path}`);
    assert.equal(sha256(body), entry.sha256, `Wrong SHA-256: ${entry.path}`);
    total += body.length;
  }
  return total;
}

function measure() {
  const logical = verifyFiles(manifest.files);
  const sampleBytes = verifyFiles(manifest.cos_samples);
  const estimated = manifest.files.reduce((total, entry) => total + Math.ceil(entry.bytes / 4096) * 4096, 32768);
  assert.equal(logical, manifest.retained_bytes);
  assert.equal(estimated, manifest.estimated_allocated_bytes_with_32k_directory_reserve);
  assert.equal(sampleBytes, 375984);
  assert.ok(estimated <= limit);
  const temp = mkdtempSync(join(tmpdir(), "imd-shot-budget-"));
  const staged = join(temp, "shots");
  const copied = [];
  try {
    mkdirSync(staged);
    for (const { path } of manifest.files) {
      cpSync(shotFile(path), join(temp, path));
      copied.push(join(temp, path));
    }
    const du = (flag) => Number(execFileSync("du", [flag, staged], { encoding: "utf8" }).trim().split(/\s+/)[0]);
    const diskKiB = du("-sk");
    const diskMiB = du("-sm");
    const stagedBytes = manifest.files.reduce((total, { path }) => total + statSync(join(temp, path)).size, 0);
    console.log(JSON.stringify({ platform: process.platform, retained: manifest.files.length, stagedBytes, estimated, diskKiB, diskMiB, sampleCount: manifest.cos_samples.length, sampleBytes }));
    assert.equal(stagedBytes, logical);
    assert.ok(Number.isInteger(diskKiB) && diskKiB > 0 && diskKiB * 1024 <= limit, "Exceeded strict 3 MiB allocated budget");
    assert.ok(Number.isInteger(diskMiB) && diskMiB > 0 && diskMiB <= 3, "Exceeded production du -sm budget");
  } finally {
    for (const path of copied) unlinkSync(path);
    rmdirSync(staged);
    rmdirSync(temp);
  }
}

function prefix() {
  const { GITHUB_RUN_ID: id, GITHUB_RUN_ATTEMPT: attempt } = process.env;
  assert.match(id ?? "", /^[1-9]\d*$/);
  assert.match(attempt ?? "", /^[1-9]\d*$/);
  return `_qa/shots-probe/20261230-3eefebb/${id}-${attempt}/`;
}

const objectKey = (entry) => prefix() + entry.path.slice("shots/".length);
const objectUrl = (key) => `https://${host}/${key}`;
const hmac = (key, message) => createHmac("sha1", key).update(message).digest("hex");
const encode = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

function putAuthorization(key, signed, id, secret, now) {
  const time = `${now - 60};${now + 600}`;
  const headerList = Object.keys(signed).sort();
  const canonical = headerList.map((name) => `${name}=${encode(signed[name])}`).join("&");
  const format = `put\n/${key}\n\n${canonical}\n`;
  const stringToSign = `sha1\n${time}\n${createHash("sha1").update(format).digest("hex")}\n`;
  return `q-sign-algorithm=sha1&q-ak=${encode(id)}&q-sign-time=${time}&q-key-time=${time}&q-header-list=${headerList.join(";")}&q-url-param-list=&q-signature=${hmac(hmac(secret, time), stringToSign)}`;
}

const errCode = (body) => body.match(/<Code>([A-Za-z0-9_-]{1,60})<\/Code>/)?.[1] ?? "-";

async function upload() {
  const { COS_BUCKET: bucket, COS_REGION: region, COS_SECRET_ID: id, COS_SECRET_KEY: secret, GITHUB_ACTIONS: actions, GITHUB_REPOSITORY: repo, GITHUB_REF: ref } = process.env;
  // Do not allow this script's write path outside the dedicated CI branch and known bucket.
  assert.ok(actions === "true" && repo === "kolbyzhu5/indie-maker-directory" && ref === "refs/heads/qa/cos-shot-probe-20261230", "Upload is restricted to the QA workflow");
  assert.ok(bucket && region && id && secret, "Missing existing Actions COS configuration");
  assert.ok(`${bucket}.cos.${region}.myqcloud.com` === host, "Configured COS bucket differs from the reviewed endpoint");
  verifyFiles(manifest.cos_samples);
  const now = Number(execFileSync("date", ["+%s"], { encoding: "utf8" }).trim());
  assert.ok(Number.isInteger(now) && now > 0, "Invalid runner clock");
  console.log(`Probe prefix: ${prefix()}`);
  let uploaded = 0;
  for (const entry of manifest.cos_samples) {
    const body = readFileSync(shotFile(entry.path));
    const key = objectKey(entry);
    const headers = {
      "cache-control": "no-store",
      "content-md5": createHash("md5").update(body).digest("base64"),
      "content-type": "image/webp",
      host,
      "x-cos-forbid-overwrite": "true",
    };
    const response = await fetch(objectUrl(key), {
      method: "PUT", body, headers: { ...headers, authorization: putAuthorization(key, headers, id, secret, now) },
      redirect: "error", signal: AbortSignal.timeout(10000),
    });
    const code = errCode(await response.text());
    assert.ok(response.status === 200, `PUT ${entry.path}: HTTP ${response.status} ${code}; ${uploaded} prior uploads succeeded`);
    uploaded++;
  }
  console.log(`PUT ${uploaded}/${manifest.cos_samples.length} OK`);
}

async function verifyHttp() {
  const contexts = [
    ["main", "https://indiemaker.cn/"], ["mirror", "https://kolbyzhu5.github.io/"],
    ["none", null], ["other-site", "https://example.org/"],
  ];
  for (const [label, referer] of contexts) {
    const headers = referer ? { referer } : {};
    const stats = { HEAD: {}, GET: {}, sha256Matches: 0, webpMimeHEAD: 0, webpMimeGET: 0, dispositions: {} };
    const increment = (counts, key) => { counts[key] = (counts[key] ?? 0) + 1; };
    const walk = async (entries) => {
      for (const entry of entries) {
        const url = objectUrl(objectKey(entry));
        for (const method of ["HEAD", "GET"]) {
          const res = await fetch(url, { method, headers, redirect: "manual", signal: AbortSignal.timeout(10000) });
          const body = method === "GET" ? Buffer.from(await res.arrayBuffer()) : null;
          const code = res.ok || !body ? "-" : errCode(body.toString("utf8"));
          increment(stats[method], code === "-" ? res.status : `${res.status}/${code}`);
          if (!res.ok) continue;
          if (res.headers.get("content-type")?.split(";")[0] === "image/webp") stats[`webpMime${method}`]++;
          if (method === "GET") {
            if (body.length === entry.bytes && isWebP(body) && sha256(body) === entry.sha256) stats.sha256Matches++;
            const disposition = res.headers.get("content-disposition")?.split(";")[0].toLowerCase();
            increment(stats.dispositions, disposition === "attachment" || disposition === "inline" ? disposition : disposition ? "other" : "absent");
          }
        }
      }
    };
    await Promise.all(Array.from({ length: 4 }, (_, index) => walk(manifest.cos_samples.filter((_, i) => i % 4 === index))));
    console.log(`${label}: ${JSON.stringify(stats)}`);
    if (["main", "mirror"].includes(label) && (stats.HEAD[200] !== 24 || stats.GET[200] !== 24 || stats.sha256Matches !== 24 || stats.webpMimeHEAD !== 24 || stats.webpMimeGET !== 24)) process.exitCode = 1;
  }
}

try {
  const action = process.argv[2];
  if (action === "--measure") measure();
  else if (action === "--upload") await upload();
  else if (action === "--http") await verifyHttp();
  else throw new Error("Use --measure, --upload or --http");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

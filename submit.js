import { getCurrentLocale, setLocale, categoryName } from "/i18n.js";
import { validateSubmission } from "/submit-fields.js";

// L1 收录表单：客户端即时校验 → /api/submit → 状态反馈。
// 文案自带小型双语句典，不改动全站 i18n.js；L2 再统一并入主字典。

const TEXT = {
  zh: {
    crumb: "提交收录", title: "提交产品收录",
    lead: "填写一次，信息直接进入审核队列。通过后由每日同步自动上架，不需要来回发邮件。",
    name: "产品名", url: "产品网址", urlHint: "已收录的产品会自动提示重复，不必重复提交。",
    desc: "一句话介绍", maker: "开发者 / 团队", cats: "分类", catsHint: "最多选 3 个",
    catsNote: "分类决定它在目录里的归类，选最贴切的即可。",
    email: "联系邮箱", emailOpt: "选填，仅在需要补资料时使用",
    submit: "提交收录申请", submitNote: "提交后立刻拿到编号，通常 3 个工作日内处理完。",
    submitting: "提交中…",
    sideTitle: "提交后会经过什么",
    step1: "填写表单，字段结构化入队", step2: "自动校验：URL 去重、格式、限流",
    step3: "人工复核，标 通过 / 驳回", step4: "写入收录源 → 每日同步上架",
    step1When: "约 1 分钟", step2When: "即时", step3When: "3 个工作日内", step4When: "通过后 1 天内",
    trackNote: "编号 #N 是唯一的进度凭证：提交成功后页面直接给出这条申请的实时状态链接，之后凭编号也能查。",
    timingTitle: "审核要多久",
    timingNormal: "正常情况下 3 个工作日内处理完",
    timingNormalNote: "工作日指周一至周五，不含法定节假日。",
    timingSlow: "超过 5 个工作日没动静",
    timingSlowNote: "说明积压了。带上编号发邮件，会挑出来优先处理，不必重新提交。",
    timingReject: "没通过会写明原因",
    timingRejectNote: "按原因改完可以重新提交，不影响后续收录，也不占用名额。",
    ruleTitle: "收录标准",
    ruleBody: "独立开发者或一人公司做的产品；能打开、能说清解决什么问题。不收付费收录，不做竞价排名。同一网站 7 天内只受理一次，同一开发者每天限 1 条；开发者名用「XX Team」模板、域名蹭热门模型名、攻略 / wiki / 非官方站，默认不收录。",
    errName: "请填写产品名（2–60 字）。", errUrl: "请填写可访问的 http/https 网址。",
    errDescription: "介绍请写 10–160 字，说清它解决什么问题。", errMaker: "请填写开发者或团队名。",
    errEmail: "邮箱格式不正确，或留空即可。", errCategories: "请选 1–3 个分类。",
    errPrivate: "内容里不要写邮箱、电话等个人信息。", errInput: "请检查填写内容。",
    errBot: "提交未被接受，请稍后重试。",
    errBusy: "提交太频繁了，请稍后再试。",
    errRateIp: "同一网络 1 小时内最多提交 3 条，请稍后再试。",
    errRateMaker: "同一开发者每天限提交 1 条，请明天再来。",
    errDuplicateSite: "这个网站最近已有申请在审核中或已收录，无需重复提交。",
    errTooFast: "提交太快了，请核对一下内容再提交。",
    errPow: "安全校验未通过，请刷新页面后重试。",
    checking: "安全校验中…",
    errUnavailable: "收录通道暂未开启，可先通过「联系我们」发邮件。",
    errUpstream: "提交暂时失败，请稍后重试；也可以直接发邮件给我们。",
    ok: "已收到，审核编号 #", okNote: "通过后由每日同步自动上架，不需要再次提交。",
    okLink: "查看审核进度",
    dryRun: "本地测试模式：校验与限流已完整走通，未向 GitHub 发送任何请求。",
    descPlaceholder: "它解决什么问题？不要写功能清单或营销词，120 字以内。",
    emailPlaceholder: "不公开，不会写进审核队列"
  },
  en: {
    crumb: "Submit a product", title: "Submit your product",
    lead: "One form, straight into the review queue. Approved picks go live with the daily sync — no email back-and-forth.",
    name: "Product name", url: "Product URL", urlHint: "Already listed? We'll flag it as a duplicate.",
    desc: "One-line description", maker: "Maker / team", cats: "Categories", catsHint: "pick up to 3",
    catsNote: "Categories decide where it appears in the directory.",
    email: "Contact email", emailOpt: "optional, only if we need more info",
    submit: "Submit for review", submitNote: "You get a ticket number immediately — usually reviewed within 3 business days.",
    submitting: "Submitting…",
    sideTitle: "What happens next",
    step1: "Your fields enter the review queue", step2: "Auto checks: URL, format, rate limit",
    step3: "Manual review, labelled approved / rejected", step4: "Written to the source list → daily sync",
    step1When: "~1 min", step2When: "instant", step3When: "within 3 business days", step4When: "within 1 day",
    trackNote: "Your ticket #N is the tracking key: the success message links straight to this submission's live status, and the number works later too.",
    timingTitle: "How long it takes",
    timingNormal: "Usually handled within 3 business days",
    timingNormalNote: "Business days are Monday–Friday, excluding public holidays.",
    timingSlow: "Nothing after 5 business days",
    timingSlowNote: "That means a backlog. Email us with the ticket number and we'll pull it forward — no need to resubmit.",
    timingReject: "Rejections come with a reason",
    timingRejectNote: "Fix what's noted and resubmit; it costs nothing and doesn't affect later listings.",
    ruleTitle: "What we list",
    ruleBody: "Products built by indie makers or one-person companies; working, with a clear purpose. No paid listings, no ranking for sale. One submission per site per 7 days and per maker per day; template maker names like \"XX Team\", domains riding on trending model names, and guide / wiki / unofficial fan sites are not listed.",
    errName: "Enter a product name (2–60 characters).", errUrl: "Enter a reachable http/https URL.",
    errDescription: "Description must be 10–160 characters.", errMaker: "Enter the maker or team name.",
    errEmail: "Invalid email — or just leave it empty.", errCategories: "Pick 1–3 categories.",
    errPrivate: "Don't include emails or other personal data.", errInput: "Please check your input.",
    errBot: "Submission not accepted, please try again later.",
    errBusy: "Too many submissions, please try again later.",
    errRateIp: "At most 3 submissions per network per hour. Please try later.",
    errRateMaker: "One submission per maker per day. Please come back tomorrow.",
    errDuplicateSite: "This site already has a recent or listed submission — no need to resubmit.",
    errTooFast: "That was too fast — please review your entry and submit again.",
    errPow: "Security check failed. Please refresh the page and retry.",
    checking: "Running a security check…",
    errUnavailable: "Submissions are not open yet; reach us via Contact.",
    errUpstream: "Submission failed, please try again or email us.",
    ok: "Received, ticket #", okNote: "Approved picks go live with the daily sync — no need to resubmit.",
    okLink: "Track the review",
    dryRun: "Local test mode: validation and rate limiting ran fully; nothing was sent to GitHub.",
    descPlaceholder: "What problem does it solve? No feature lists or marketing copy, ~120 characters.",
    emailPlaceholder: "Not public, never written to the review queue"
  }
};

// 英文首页的入口带 ?lang=en，让同一张表单切到英文字典；不写入 localStorage，
// 避免用户回到中文首页时被强制显示英文。
if (new URLSearchParams(location.search).get("lang") === "en") setLocale("en", false);
const locale = getCurrentLocale() === "en" ? "en" : "zh";
const S = TEXT[locale];
document.documentElement.lang = locale === "en" ? "en" : "zh-CN";
if (locale === "en") {
  document.title = "Submit your product - Indie Maker";
  // 表单之外的静态外壳（品牌、顶栏、面包屑、分类标签）也切到英文；
  // 分类 checkbox 的 value 保持中文原名，只替换显示文本，不影响校验与提交。
  const brand = document.querySelector(".site-header .brand");
  if (brand) {
    brand.setAttribute("aria-label", "Indie Maker home");
    // LOGO 已统一为共享 SVG，图形不随界面语言变化（去掉旧的 .brand-seal 文本替换）。
    brand.querySelector("strong").textContent = "Indie Maker";
    brand.querySelector("small").textContent = "Independent maker · AI tool directory";
  }
  const nav = document.querySelector(".top-nav");
  if (nav) {
    nav.setAttribute("aria-label", "Main navigation");
    const labels = ["Categories", "Rankings", "Topics", "Weekly", "Open source"];
    nav.querySelectorAll("a:not(.detail-lang)").forEach((a, i) => { if (labels[i]) a.textContent = labels[i]; });
    const langLink = nav.querySelector(".detail-lang");
    if (langLink) {
      langLink.textContent = "中文";
      langLink.href = "/?lang=zh";
      langLink.setAttribute("hreflang", "zh-CN");
      langLink.setAttribute("lang", "zh-CN");
    }
  }
  const crumb = document.querySelector(".breadcrumb");
  if (crumb) {
    crumb.setAttribute("aria-label", "Breadcrumb");
    const home = crumb.querySelector("a");
    if (home) { home.textContent = "Home"; home.href = "/en/"; }
  }
  for (const chip of document.querySelectorAll("#sfChips .sf-chip")) {
    const span = chip.querySelector("span"), input = chip.querySelector("input");
    if (span && input) span.textContent = categoryName(input.value);
  }
  const nameInput = document.getElementById("sfName"), makerInput = document.getElementById("sfMaker");
  if (nameInput) nameInput.placeholder = "e.g. Toonflow";
  if (makerInput) makerInput.placeholder = "GitHub ID or team name";
}
for (const el of document.querySelectorAll("[data-sub-i18n]")) {
  const value = S[el.dataset.subI18n];
  if (value) el.textContent = value;
}
const desc = document.getElementById("sfDesc");
const email = document.getElementById("sfEmail");
if (desc) desc.placeholder = S.descPlaceholder;
if (email) email.placeholder = S.emailPlaceholder;

const form = document.getElementById("submitForm");
const button = document.getElementById("sfSubmit");
const statusBox = document.getElementById("sfStatus");
const FIELD_IDS = { name: "sfName", url: "sfUrl", description: "sfDesc", maker: "sfMaker", email: "sfEmail" };

export function setStatus(kind, message, link) {
  statusBox.className = `sf-status is-${kind}`;
  statusBox.replaceChildren(document.createTextNode(message));
  if (link) {
    const a = document.createElement("a");
    a.href = link;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = ` ${S.okLink} ↗`;
    statusBox.appendChild(a);
  }
  statusBox.hidden = false;
}

function showFieldError(code) {
  const message = S["err" + code.charAt(0).toUpperCase() + code.slice(1).replace(/-([a-z])/gu, (_, c) => c.toUpperCase())];
  setStatus("error", message || S.errInput);
  const target = document.getElementById(FIELD_IDS[code]);
  if (target) { target.setAttribute("aria-invalid", "true"); target.focus(); }
  else if (code === "categories") document.getElementById("sfChips").querySelector("input")?.focus();
}

// ── 工作量证明（PoW）：页面打开就领题并在后台算好，提交时直接带上 ──────────
// 服务端要求 sha256(token:nonce) 有 bits 个前导零比特，且题目签发后至少 minDwellMs 才收。
let powState = null;
const SERVER_CODES = {
  "rate-ip": "errRateIp", "rate-maker": "errRateMaker", "duplicate-site": "errDuplicateSite",
  "too-fast": "errTooFast", "pow": "errPow", "pow-expired": "errPow", "pow-replay": "errPow", busy: "errBusy"
};

function zeroBits(bytes) {
  let bits = 0;
  for (const b of bytes) {
    if (b === 0) { bits += 8; continue; }
    bits += Math.clz32(b) - 24;
    break;
  }
  return bits;
}

async function solvePow(token, bits) {
  const enc = new TextEncoder();
  for (let n = 0; ; n++) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(token + ":" + n)));
    if (zeroBits(digest) >= bits) return String(n);
    if (n % 4000 === 3999) await new Promise((r) => setTimeout(r, 0));
  }
}

function preparePow(fetchImpl = fetch) {
  const state = { at: Date.now(), ready: null };
  state.ready = (async () => {
    const res = await fetchImpl("/api/submit", {
      method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
      body: JSON.stringify({ action: "challenge" })
    });
    const data = await res.json();
    if (!res.ok || !data?.token) throw new Error("challenge");
    state.at = Date.now();
    const nonce = await solvePow(data.token, data.bits);
    return { token: data.token, nonce, minDwellMs: Number(data.minDwellMs) || 0 };
  })();
  state.ready.catch(() => { if (powState === state) powState = null; });
  powState = state;
  return state;
}

async function readyPow(fetchImpl) {
  if (!powState || Date.now() - powState.at > 25 * 60_000) preparePow(fetchImpl);
  const state = powState;
  const pow = await state.ready;
  const wait = state.at + pow.minDwellMs + 300 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  powState = null; // 单次有效：下一次提交重新领题
  return { token: pow.token, nonce: pow.nonce };
}

const ERROR_TEXT = {
  403: "errUpstream", 415: "errUpstream", 422: "errInput",
  429: "errBusy", 503: "errUnavailable", 502: "errUpstream", 504: "errUpstream"
};

export async function submitForm(fetchImpl = fetch) {
  for (const el of form.querySelectorAll("[aria-invalid]")) el.removeAttribute("aria-invalid");
  const payload = {
    name: form.elements.name.value,
    url: form.elements.url.value,
    description: form.elements.description.value,
    maker: form.elements.maker.value,
    email: form.elements.email.value,
    website: form.elements.website.value,
    categories: [...form.querySelectorAll('input[name="categories"]:checked')].map((x) => x.value)
  };
  const local = validateSubmission(payload);
  if (!local.ok) { showFieldError(local.error === "bot" ? "Bot" : local.error); return { ok: false, error: local.error }; }

  button.disabled = true;
  button.textContent = S.submitting;
  setStatus("info", S.checking);
  let pow;
  try { pow = await readyPow(fetchImpl); }
  catch {
    setStatus("error", S.errPow);
    button.disabled = false; button.textContent = S.submit;
    return { ok: false, error: "pow" };
  }
  setStatus("info", S.submitting);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetchImpl("/api/submit", {
      method: "POST", headers: { "Content-Type": "application/json" },
      signal: controller.signal, cache: "no-store",
      body: JSON.stringify({ ...local.value, pow })
    });
    let data = null;
    try { data = await response.json(); } catch { /* 非 JSON 响应按通用错误处理 */ }
    if (!response.ok) {
      const code = data?.error;
      const fieldKey = code && FIELD_IDS[code] ? code : null;
      if (fieldKey) { showFieldError(fieldKey); return { ok: false, error: code }; }
      if (code === "bot") { setStatus("error", S.errBot); return { ok: false, error: code }; }
      if (code && SERVER_CODES[code]) { setStatus("error", S[SERVER_CODES[code]]); preparePow(fetchImpl); return { ok: false, error: code }; }
      setStatus("error", S[ERROR_TEXT[response.status]] || S.errUpstream);
      return { ok: false, error: code || String(response.status) };
    }
    if (data?.dryRun) { setStatus("ok", S.dryRun); return { ok: true, dryRun: true }; }
    setStatus("ok", `${S.ok}${data.number}。${S.okNote}`, data.url);
    return { ok: true, number: data.number, url: data.url };
  } catch {
    setStatus("error", S.errUpstream);
    return { ok: false, error: "network" };
  } finally {
    clearTimeout(timer);
    button.disabled = false;
    button.textContent = S.submit;
  }
}

form.addEventListener("submit", (event) => { event.preventDefault(); void submitForm(); });
// 打开页面即领题并后台求解，用户填表期间就算完，提交时无感
if (typeof crypto !== "undefined" && crypto.subtle) preparePow();
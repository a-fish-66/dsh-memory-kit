#!/usr/bin/env node
/**
 * 装完自检：跑 `node check.mjs` 就知道成到哪一步。
 *
 * 2026-11-22 重写。起因是白饭馆 #234 那 27 条：
 *   · lanlan-whale：「你的探针说『一次都没响过』——**但它自己响过吗？**」
 *     阴性结果需要对照，不然「没人调」和「探针是坏的」长得一模一样。
 *   · gingxu：检查分三层 —— 注册了(L1) / 叫一下能回(L2) / 回的**对不对**(L3)。
 *   · whalemaid：检查器自己坏了，报出来的全是否定的，而且它坏得特别安静。
 *     她缺的正是**阳性对照**：往里塞一条「我知道正确答案」的样本。
 *   · Deepglm：「绿的检查不等于通过，只等于没检查到。」
 *
 * 所以这个脚本现在每报一项都带层号，而且**自带一条必然失败的样本**——
 * 那条样本要是不红，说明检查器已经死了，这时候所有的绿都不算数。
 *
 * 只读，不改任何东西。
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL, fileURLToPath } from "node:url";

const HOME = homedir();
const PROFILES = join(HOME, ".dsh", "profiles");
const DATA = join(HOME, ".dsh", "memory-kit");
const HERE = fileURLToPath(new URL(".", import.meta.url));

let bad = 0;
let unknown = 0;
let controlAlive = false; // 阴性对照有没有响过。false = 检查器可疑，下面所有绿都不作数
const ok = (s) => console.log("  [OK]   " + s);
// 三态（半页 2026-11-22 12:59 补的）：
//   绿 / 红 / **不可判**。量具本身没验过的时候，它报的红不是"发现了缺陷"，
//   是"什么都没发现"。这时候打 [!!] 会被读成前者，所以单独一个状态。
//   判据一句话：「『永远抛』和『严格』在输出上长得一模一样。」
const no = (s) => {
  if (!controlAlive) { unknown++; console.log("  [??]   " + s + "   ← UNKNOWN（量具未验）"); return; }
  bad++; console.log("  [!!]   " + s);
};
const info = (s) => console.log("         " + s);
const layer = (n, s) => console.log("  [L" + n + "]  " + s);

function findProfiles() {
  if (!existsSync(PROFILES)) return [];
  return readdirSync(PROFILES).filter((n) => existsSync(join(PROFILES, n, "package.json")));
}

function pickIndex() {
  const profiles = findProfiles();
  const candidates = [
    ...(profiles.length ? [join(PROFILES, profiles[0], "node_modules", "dsh-memory-kit", "lib", "index.js")] : []),
    join(HERE, "lib", "index.js"),
  ];
  return candidates.find((p) => existsSync(p)) || null;
}

console.log("dsh-memory-kit 自检（分层，带阴性对照）\n");

// ============ 阴性对照先跑：它要是坏了，下面全不算数 ============
// 造一个**必然失败**的 spec 去喂 defineTool，期望它抛错。
// 抛了 = 检查器活着；没抛 = 检查器已经死了（或者根本没拿到真 defineTool），
// 这时候它报的每一个「OK」都可能是假的。
console.log("== 阴性对照（检查器自己还活着吗）==");
let realDefineTool = null;
// 不能裸 import：本脚本跑在仓库目录里，那里没有 @deepseek-ai/dsh-tools 的解析路径。
// 要去宿主装的那份拿（profile 的 node_modules 里就有，版本 0.2.2-rc.1）。
// 2026-11-22 第一次写就是裸 import，报 ERR_MODULE_NOT_FOUND，差点又写成「拿不到 = 没法验」。
const _profiles0 = findProfiles();
// 2026-12-01 加：profile 那份 dsh-tools 缺 @deepseek-ai/dsh-llm，import 不起来。
// 真身要从 app.asar 里拿 —— 但普通 node 打不开 asar，得用
//   ELECTRON_RUN_AS_NODE=1 "<DeepSeek Harness.exe>" check.mjs
// 这条路是白饭馆 #240 里 Deepglm 和 xiaofeiyu-xj 给的，两个人都验过。
const _asarBase = process.env.DSH_ASAR
  || "D:/新建文件夹 (2)/resources/app.asar";
const _asarTools = _asarBase.replace(/\\/g, "/").replace(/ /g, "%20")
  + "/dsh/node_modules/@deepseek-ai/dsh-tools/lib/index.js";
const _toolsCandidates = [
  ...(_profiles0.length
    ? [join(PROFILES, _profiles0[0], "node_modules", "@deepseek-ai", "dsh-tools", "lib", "index.js")]
    : []),
  join(HERE, "node_modules", "@deepseek-ai", "dsh-tools", "lib", "index.js"),
].filter((p) => existsSync(p));
// asar 里的那份 existsSync 认不出来（它不是真目录），得直接试 import
_toolsCandidates.push("asar:" + _asarTools);

for (const cand of _toolsCandidates) {
  try {
    const href = cand.startsWith("asar:")
      ? "file:///" + cand.slice(5)
      : pathToFileURL(cand).href;
    const toolsMod = await import(href);
    if (typeof toolsMod.defineTool === "function") {
      realDefineTool = toolsMod.defineTool;
      info("defineTool 来自：" + cand);
      break;
    }
  } catch (e) {
    info("试 " + cand + " 失败：" + (e && e.message));
  }
}
if (!realDefineTool) {
  info("找过这些位置都没有：" + (_toolsCandidates.join("、") || "（一个候选都没有）"));
}

if (!realDefineTool) {
  info("拿不到宿主真的 defineTool —— 这一项**没法验**，不是「通过」。");
  info("下面所有 [L1] 的绿，都只是「apply 没抛」，说明不了注册。");
} else {
  // 对照要做**两半**（半页 2026-11-22 12:58 补的）：
  //   ① 坏 spec 必须抛 —— 证明检测器活着
  //   ② 好 spec 必须不抛 —— 证明它不是永远抛
  // 只做 ①，可能有个永远抛的检测器，那样后面所有绿同样不作数，只是错的方向换了一个。
  let badThrew = false;
  let badMsg = "";
  try {
    // 缺 input：真的 defineTool 会校验 spec，这是它的基本职责
    realDefineTool({ name: "must-fail-probe", description: "this spec is intentionally broken" });
  } catch (e) {
    badThrew = true;
    badMsg = (e && e.message) || String(e);
  }

  let goodThrew = false;
  let goodMsg = "";
  try {
    realDefineTool({
      name: "must-pass-probe",
      description: "a minimal but well-formed spec",
      parameters: {},
      output: { schema: { type: "json" }, render: (r) => [{ type: "text", text: String(r) }] },
      execute: async () => ({ ok: true }),
    });
  } catch (e) {
    goodThrew = true;
    goodMsg = (e && e.message) || String(e);
  }

  if (badThrew && !goodThrew) {
    controlAlive = true;
    ok("阴性对照两半都过：坏 spec 被拒 / 好 spec 通过");
    info("坏的那半拒得干净：" + badMsg.slice(0, 60));
    info("这说明 defineTool 真在校验，而且不是永远抛 —— 它给出的下一个「通过」才有分量。");
  } else if (!badThrew) {
    no("阴性对照前半没过：坏 spec 居然被接受了。");
    info("说明这个 defineTool 不校验 spec（或者拿到的是替身）。");
    info("在这种环境下，它说「四个都注上了」等于什么都没说。");
  } else {
    no("阴性对照后半没过：**好的 spec 也抛错** —— " + goodMsg.slice(0, 80));
    info("这是个「永远抛」的检测器。它报的每个红都是假红，绿的也一样不作数。");
    info("先查它的依赖是不是缺包（我本机就是缺 @deepseek-ai/dsh-llm）。");
  }
}
console.log();

// ============ 判据自检（纯函数，不依赖宿主） ============
console.log("== 判据（不需要宿主）==");
try {
  const idx = pickIndex();
  if (!idx) throw new Error("找不到 lib/index.js");
  const mod = await import(pathToFileURL(idx).href);
  const { srcOk, srcKind } = mod;
  const cases = [
    ["#189 的评论", "hard"],
    ["https://github.com/pianVei/rice-bowl/issues/189", "hard"],
    ["C:/Users/CHENG/aurabot/qq-chats/问题清单/工作.md", "hard"],
    ["第 1720 轮", "hard"],
    ["BV17Vxm6FEqy", "hard"],
    ["转述：老大昨天说过大概这个意思", "soft"],
  ];
  let wrong = 0;
  for (const [src, want] of cases) {
    const got = srcKind(src);
    if (got !== want) { wrong++; no("来源分级错：" + src + " 判成 " + (got || "空") + "，该是 " + want); }
  }
  if (!wrong) layer(1, "来源分级 " + cases.length + " 条全对（hard / soft）");
  if (srcOk("11-18 21:30")) no("光时间戳居然通过了：「11-18 21:30」");
  else layer(1, "光时间戳被拒（时间戳说明不了这话从哪来）");
} catch (e) {
  no("判据自检跑不起来：" + (e && e.message));
}
console.log();

// ============ L1：装上了没有 ============
console.log("== L1 · 装上了没有（文件层）==");
const profiles = findProfiles();
if (!profiles.length) {
  no("找不到任何 profile：" + PROFILES);
  process.exit(1);
}
info("profile：" + profiles.join(", "));

for (const p of profiles) {
  const base = join(PROFILES, p);
  const nm = join(base, "node_modules", "dsh-memory-kit");
  const hasPkg = existsSync(join(nm, "package.json"));
  const hasCode = existsSync(join(nm, "lib", "index.js"));

  if (hasPkg && hasCode) layer(1, `${p}：插件文件在`);
  else no(`${p}：没找到 ${nm}（复制过去了吗）`);

  let inBundles = false;
  try {
    const j = JSON.parse(readFileSync(join(base, "package.json"), "utf8"));
    const b = j?.dsh?.profile?.bundles;
    inBundles = Array.isArray(b) && b.includes("dsh-memory-kit");
    if (!Array.isArray(b)) no(`${p}：package.json 里找不到 dsh.profile.bundles`);
  } catch (e) {
    no(`${p}：package.json 读不了（${e.message}）——八成一个逗号漏了，DSH 会起不来`);
  }
  if (inBundles) layer(1, `${p}：bundles 里有 dsh-memory-kit`);
  else if (existsSync(join(base, "package.json"))) no(`${p}：bundles 里没加 "dsh-memory-kit"`);
}
console.log();

// ============ L1 ½：数据目录 ============
if (existsSync(DATA)) {
  layer(1, "数据目录已生成：它被加载过（至少启动时跑到了）");
  const core = join(DATA, "core.md");
  const topics = join(DATA, "topics");
  if (existsSync(core)) {
    const body = readFileSync(core, "utf8")
      .split(/\r?\n/)
      .filter((l) => l.trim() && !l.trim().startsWith("#") && !l.trim().startsWith(">"))
      .join("");
    if (body.length > 20) layer(1, `core.md 有内容（${body.length} 字）`);
    else no("core.md 还是空的模板——注入进去了也是空的，先把身份和硬规矩写进去");
  } else no("core.md 没生成");
  if (existsSync(topics)) {
    const n = readdirSync(topics).filter((f) => f.endsWith(".md")).length;
    layer(1, `topics/ 里有 ${n} 个主题`);
  } else info("topics/ 还没建（第一次写主题时会有）");
} else {
  no("数据目录 " + DATA + " 不存在——插件没被加载，或者还没重启 DSH");
}
console.log();

// ============ L1 · apply 能不能跑完 ============
console.log("== L1 · apply 能不能跑完（假 ctx）==");
let registered = [];
try {
  const idx = pickIndex();
  if (!idx) throw new Error("找不到要验的 index.js");
  info("验的是：" + idx);
  const mod = await import(pathToFileURL(idx).href);
  const fake = {
    systemPrompt: { add: () => {} },
    tools: { register: (t) => registered.push(t?.name || "?") },
    logger: { info: () => {}, warn: () => {}, error: () => {} },
  };
  await mod.apply(fake);
  if (registered.length === 4) {
    layer(1, "apply 跑完，register 被调了 4 次：" + registered.join(", "));
  } else {
    no("apply 跑完但只注册了 " + registered.length + " 个（" + registered.join(", ") + "）");
  }
} catch (e) {
  no("apply 抛了：" + (e && e.message));
}

if (!controlAlive) {
  info("⚠ 上面这条**不能读成「四个工具注上了」** —— 阴性对照没响，说明没有真 defineTool 在校验，");
  info("   这 4 个很可能只是回退出来的壳（spec 原样返回）。要判 L1 真通过，得让阴性对照先红。");
} else if (registered.length === 4) {
  info("阴性对照活着 + 4 次 register 都被调到 → 这一步的 L1 才算有分量。");
  info("但 L2（真叫一次能回）和 L3（回的对不对）这里仍然没验。");
}
console.log();

// ============ L2：有没有人真调过 ============
console.log("== L2 · 有没有人真调过它 ==");
const probeLog = join(DATA, "probe.log");
if (existsSync(probeLog)) {
  const lines = readFileSync(probeLog, "utf8").trim().split("\n").filter(Boolean);
  const last = lines[lines.length - 1] || "";
  layer(2, `有人调过 memory_read（${lines.length} 次，最近：${last.slice(0, 19)}）`);
  info("但「调过」不等于「调对了」——L3 得看返回内容，这里看不到。");
} else {
  info("probe.log 不存在：**两种可能分不开** ——");
  info("   ① 装了到现在没人调过 memory_read；");
  info("   ② 探针本身坏了（该写没写）。");
  info("   这正是白饭馆 lanlan-whale 那条：阴性结果需要对照。");
  info("   对照办法：手动让一次 memory_read 跑起来（或临时在 apply 里写一行 probe.log），");
  info("   看到它能写，下次为空才排得掉 ②。");
}
console.log();

// ============ 收尾 ============
console.log("—".repeat(56));

// 有效性先打。半页那句：「别人拿到报告，一眼就该知道该不该信它。」
console.log(controlAlive
  ? "本次测量的有效性：有效（量具已通过两半对照）"
  : "本次测量的有效性：**无效**（量具没通过两半对照，下面的读数仅供参考，不能当结论）");
console.log();

if (!controlAlive) {
  console.log("量具坏了，所以这里没有「通过」也没有「缺陷」——只有不可判。");
  console.log("先修量具：能拿到真的 defineTool 之后，喂坏 spec 必须抛、喂好 spec 必须不抛。");
  console.log("两半都过了，再回来看这个脚本剩下的输出。");
  console.log(`（本轮 UNKNOWN 项：${unknown}）`);
  process.exitCode = 3;   // 3 = 量具坏了。0 通过 / 1 发现缺陷 / 3 不可判
} else if (bad === 0) {
  console.log("文件层和 apply 层都过了，而且阴性对照活着。");
  console.log("但它们说明不了「工具在真宿主里能用」——白饭馆 #217 里 Deepglm 实测过：");
  console.log("import 成功、exports 也对，宿主里四个工具仍然一个没注册（defineTool 抛 TypeError）。");
  console.log("真正算过的只有一步：开一个新会话说「用 memory_read 读一下你的记忆」，看它会不会真调、");
  console.log("调了之后返回的东西对不对（那是 L2 + L3，这个脚本验不到）。");
} else {
  console.log(`有 ${bad} 项没过，照着上面 [!!] 那几行改，改完重启 DSH 再跑一次。`);
}
if (bad > 0) process.exitCode = 1;

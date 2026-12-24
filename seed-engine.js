import { loadFinderData } from "https://cdn.jsdelivr.net/gh/mrdarrengriffin/seedcraft@1917f9da741124dc06f651ec2f288be850ca4ed1/demo/finder-api.js";

const TWO48 = 281474976710656;
function randomUpper() {
  const values = new Uint32Array(2);
  if (globalThis.crypto?.getRandomValues) crypto.getRandomValues(values);
  else { values[0] = Date.now() >>> 0; values[1] = Math.random() * 0x100000000 >>> 0; }
  return { lower: Number((BigInt(values[0]) << 16n | BigInt(values[1] & 0xffff)) & ((1n << 48n) - 1n)), upper: values[1] >>> 16 };
}
const WORLD_CANVAS = { width: 1200, height: 760 };

const STRUCTURE_TYPES = {
  village: "village",
  stronghold: "stronghold",
  ruined_portal: "ruined_portal"
};

const BIOME_TYPES = {
  mountain: {
    biomes: ["jagged_peaks", "frozen_peaks", "stony_peaks", "windswept_hills", "windswept_gravelly_hills", "meadow", "grove", "snowy_slopes"],
    fraction: 0.08,
    mode: "area",
    label: "منطقه کوهستانی"
  },
  forest: {
    biomes: ["forest", "birch_forest", "old_growth_birch_forest", "dark_forest", "taiga", "old_growth_pine_taiga", "old_growth_spruce_taiga", "flower_forest", "dappled_forest"],
    fraction: 0.15,
    mode: "area",
    label: "منطقه جنگلی"
  },
  desert: {
    biomes: ["desert", "badlands", "eroded_badlands", "wooded_badlands"],
    fraction: 0.12,
    mode: "area",
    label: "منطقه بیابانی"
  },
  ocean: {
    biomes: ["ocean", "deep_ocean", "cold_ocean", "deep_cold_ocean", "lukewarm_ocean", "deep_lukewarm_ocean", "warm_ocean", "frozen_ocean", "deep_frozen_ocean"],
    fraction: 0.35,
    mode: "area",
    label: "اقیانوس"
  },
  river: {
    biomes: ["river", "frozen_river"],
    mode: "near",
    label: "رودخانه"
  }
};

function toWorld(feature, extent) {
  return {
    x: Math.round((Number(feature.x) / WORLD_CANVAS.width - 0.5) * extent),
    z: Math.round((Number(feature.y) / WORLD_CANVAS.height - 0.5) * extent)
  };
}

function randomSeedParts() {
  const values = new Uint32Array(2);
  if (globalThis.crypto?.getRandomValues) crypto.getRandomValues(values);
  else {
    values[0] = Date.now() >>> 0;
    values[1] = Math.floor(Math.random() * 0x100000000) >>> 0;
  }
  const seed = BigInt.asIntN(64, (BigInt(values[0]) << 32n) | BigInt(values[1]));
  return {
    lower: Number(BigInt.asUintN(48, seed)),
    upper: Number(BigInt.asUintN(64, seed) >> 48n)
  };
}

function makeQuery(features, extent, engineInfo) {
  const availableStructures = new Set(engineInfo.structures || []);
  const availableBiomes = new Set(engineInfo.biomes || []);
  const required = [];
  const preferred = [];
  const unsupported = [];
  const skipped = [];
  let needsLayout = false;
  // Upstream Searcher.normalise() accepts at most 24 query nodes, including root/group nodes.
  let queryNodeCount = 1;

  const addConditions = (feature, id, conditions) => {
    const isPreferred = feature.priority === "preferred";
    const needsFeatureGroup = isPreferred && conditions.length > 1;
    const needsPreferredGroup = isPreferred && preferred.length === 0;
    const cost = conditions.length + (needsFeatureGroup ? 1 : 0) + (needsPreferredGroup ? 1 : 0);
    if (queryNodeCount + cost > 24) {
      unsupported.push((feature.name || feature.type) + " (محدودیت تعداد شرط‌های موتور؛ این نشانگر بررسی نشد)");
      return false;
    }
    queryNodeCount += cost;
    if (isPreferred) {
      preferred.push(needsFeatureGroup ? { t: "all", id: id + "g", c: conditions } : conditions[0]);
    } else {
      required.push(...conditions);
    }
    return true;
  };

  features.forEach((feature, index) => {
    if (feature.priority === "optional") {
      skipped.push(feature.name || feature.type);
      return;
    }

    const id = "c" + index.toString(36);
    const point = toWorld(feature, extent);
    const radius = Math.max(16, Math.min(30000, Number(feature.radius) || 500));

    if (STRUCTURE_TYPES[feature.type]) {
      const key = STRUCTURE_TYPES[feature.type];
      if (!availableStructures.has(key)) {
        unsupported.push((feature.name || feature.type) + " (ساختار در داده نسخه پیدا نشد)");
        return;
      }
      if (addConditions(feature, id, [{ t: "s", id, s: key, n: 1, r: radius, at: [point.x, point.z] }])) {
        needsLayout = true;
      }
      return;
    }

    const biomeRule = BIOME_TYPES[feature.type];
    if (biomeRule) {
      const biomes = biomeRule.biomes
        ? biomeRule.biomes.filter(name => availableBiomes.has(name))
        : biomeRule.biomes;
      if (!biomes || !biomes.length) {
        unsupported.push((feature.name || feature.type) + " (زیست‌بوم در نسخه پیدا نشد)");
        return;
      }

      // Every biome marker is one logical condition: the anchor must match AND a meaningful share
      // of the surrounding circle must match. Preferred markers are grouped so they cannot earn
      // a partial score by satisfying only the anchor or only the area.
      const conditions = [
        { t: "b", id: id + "a", b: biomes, m: "at", at: [point.x, point.z] }
      ];
      if (biomeRule.mode === "near") {
        conditions.push({ t: "b", id: id + "n", b: biomes, m: "near", r: radius, at: [point.x, point.z] });
      } else {
        const step = 16 * Math.max(1, Math.ceil(radius / 256));
        const minimumArea = step * step * 4;
        const area = Math.min(4000000, Math.max(minimumArea, Math.round(Math.PI * radius * radius * biomeRule.fraction)));
        conditions.push({ t: "b", id: id + "r", b: biomes, m: "area", r: Math.min(2048, radius), a: area, at: [point.x, point.z] });
      }
      addConditions(feature, id, conditions);
      return;
    }

    const name = feature.name || feature.type;
    const why = {
      cave: "غار: ارزیاب فعلی فقط زیست‌بوم سطحی را می‌سنجد و غار زیرزمینی را تأیید نمی‌کند",
      lake: "دریاچه: شکل آبگیر با فیلتر فعلی قابل تأیید نیست",
      island: "جزیره: نیاز به بررسی شکل زمین و ساحل دارد",
      spawn: "اسپاون: فعلاً نشانگر مرجع است و محل اسپاون واقعی را محدود نمی‌کند"
    }[feature.type] || "این نوع مکان هنوز فیلتر دقیق ندارد";
    unsupported.push(name + " (" + why + ")");
  });

  // "Required" markers must all match. Each preferred marker is one grouped condition,
  // and at least 60% of preferred markers must match in full.
  const conditions = [...required];
  const preferredThreshold = preferred.length ? Math.max(1, Math.ceil(preferred.length * 0.6)) : 0;
  if (preferred.length) {
    conditions.push({ t: "k", id: "preferred", k: preferredThreshold, c: preferred });
  }

  return {
    query: conditions.length ? { t: "all", c: conditions } : null,
    supportedCount: required.length + preferred.length,
    requiredCount: required.length,
    preferredCount: preferred.length,
    preferredThreshold,
    unsupported,
    skipped,
    needsLayout
  };
}

function localiseProgress(message) {
  const text = String(message || "");
  if (/Asking Mojang/i.test(text)) return "در حال بررسی فهرست نسخه‌های رسمی Minecraft…";
  if (/table of contents/i.test(text)) return "در حال خواندن فهرست فایل‌های Minecraft 26.3…";
  if (/Reading the .* jar/i.test(text)) return "در حال دریافت داده‌های لازم از فایل رسمی بازی…";
  if (/cache/i.test(text)) return "در حال استفاده از داده‌های ذخیره‌شده در مرورگر…";
  if (/Mojang/i.test(text)) return "در حال دریافت اطلاعات نسخه رسمی…";
  return text;
}

export class SeedSearchEngine {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.workers = [];
    this.slots = [];
    this.running = false;
    this.stopped = false;
    this.finished = false;
    this.active = false;
    this.timer = null;
    this.state = null;
    this.pendingWaitRejects = new Set();
  }

  status(message) {
    this.callbacks.onStatus?.(message);
  }

  stats() {
    if (!this.state) return;
    const s = this.state;
    const now = performance.now();
    const elapsed = Math.max(1, now - s.lastStatsAt);
    const speed = Math.max(0, Math.round((s.checked - s.lastStatsChecked) * 1000 / elapsed));
    s.lastStatsAt = now;
    s.lastStatsChecked = s.checked;
    this.callbacks.onStats?.({
      checked: s.checked,
      filtered: s.filteredSeeds,
      layouts: s.layoutsScanned,
      found: s.found,
      conditions: s.conditions,
      required: s.required,
      preferred: s.preferred,
      preferredThreshold: s.preferredThreshold,
      unsupported: s.unsupported,
      skipped: s.skipped,
      speed,
      threads: this.slots.length
    });
  }

  async start(features, extent, limit = 5, threadCount = 2) {
    this.stop(false);
    this.stopped = false;
    this.finished = false;
    this.running = false;
    this.active = true;
    this.state = null;

    const firstSeed = randomSeedParts();
    const count = Math.max(1, Math.min(3, Math.round(Number(threadCount) || 2)));
    this.status("در حال آماده‌سازی موتور دقیق Java 26.3…");

    try {
      const data = await loadFinderData({
        version: "26.3",
        stage: "structures",
        onProgress: message => {
          if (!this.stopped) this.status(localiseProgress(message));
        }
      });
      if (this.stopped) return;

      if (data.version !== "26.3") {
        throw new Error("داده رسمی دریافت‌شده متعلق به نسخه 26.3 نیست.");
      }

      this.status("داده‌ها آماده شد؛ در حال راه‌اندازی " + count + " هسته جست‌وجو…");
      this.workers = Array.from({ length: count }, () =>
        new Worker(new URL("./engine/seedfinder.worker.js", import.meta.url), { type: "module" })
      );

      const ready = await Promise.all(this.workers.map(worker =>
        this.waitFor(worker, "ready", { op: "init", pack: data.pack })
      ));
      if (this.stopped) return;

      const built = makeQuery(features, extent, ready[0]?.info || {});
      if (!built.query) {
        throw new Error("هیچ نشانگر قابل جست‌وجویی وجود ندارد. روستا، کوه، جنگل، رودخانه، بیابان، اقیانوس، استرانگ‌هولد یا پورتال خراب را روی نقشه بگذار.");
      }

      await Promise.all(this.workers.map(worker =>
        this.waitFor(worker, "query", { op: "query", q: built.query })
      ));
      if (this.stopped) return;

      this.slots = this.workers.map(worker => ({ worker, busy: false, job: null }));
      this.state = {
        cursor: firstSeed.lower,
        firstLower: firstSeed.lower,
        firstUpper: firstSeed.upper,
        firstLayoutSeen: false,
        families: [],
        randomSampling: !built.needsLayout,
        retryLower: [],
        lowerN: 256,
        upperN: 128,
        checked: 0,
        filteredSeeds: 0,
        layoutsScanned: 0,
        found: 0,
        limit: Math.max(1, Math.min(20, Number(limit) || 5)),
        id: 1,
        conditions: built.supportedCount,
        required: built.requiredCount,
        preferred: built.preferredCount,
        preferredThreshold: built.preferredThreshold,
        unsupported: built.unsupported,
        skipped: built.skipped,
        lastStatsAt: performance.now(),
        lastStatsChecked: 0
      };

      this.slots.forEach(slot => {
        slot.worker.onmessage = event => this.onWorkerMessage(slot, event.data);
        slot.worker.onerror = event => this.fail(new Error(event.message || "خطای worker"));
      });

      this.running = true;
      this.status(
        "موتور آماده است؛ " + built.supportedCount + " شرط پشتیبانی‌شده. " +
        count + " هسته فعال شد. " + (built.needsLayout
          ? "چیدمان‌های ساختاری غربال و سیدها سپس دقیق ارزیابی می‌شوند."
          : "چون شرط ساختاری نداری، سیدهای ۶۴ بیتی به‌صورت تصادفی نمونه‌برداری می‌شوند؛ این روش برای شرط‌های زیست‌بومی مناسب‌تر است.") +
        (built.preferredCount ? " از " + built.preferredCount + " شرط ترجیحی، حداقل " + built.preferredThreshold + " مورد لازم است." : "") +
        (built.unsupported.length ? " " + built.unsupported.length + " نشانگر فعلاً قابل تأیید نیست." : "")
      );
      this.stats();
      this.schedule();
      this.timer = setInterval(() => this.stats(), 700);
    } catch (error) {
      if (!this.stopped) this.fail(error);
    }
  }

  waitFor(worker, expectedOp, message) {
    return new Promise((resolve, reject) => {
      let timeout;
      const clean = () => {
        clearTimeout(timeout);
        worker.onmessage = null;
        worker.onerror = null;
        this.pendingWaitRejects.delete(cancel);
      };
      const cancel = error => {
        clean();
        reject(error);
      };
      timeout = setTimeout(() => {
        clean();
        reject(new Error("زمان پاسخ موتور تمام شد. اتصال اینترنت و بارگذاری صفحه را بررسی کن."));
      }, 120000);
      this.pendingWaitRejects.add(cancel);
      worker.onmessage = event => {
        const data = event.data || {};
        if (data.op === "error") {
          clean();
          reject(new Error(String(data.error || "موتور خطا داد").split("\n")[0]));
        } else if (data.op === expectedOp) {
          clean();
          resolve(data);
        }
      };
      worker.onerror = event => {
        clean();
        reject(new Error(event.message || "فایل موتور بارگذاری نشد."));
      };
      worker.postMessage(message);
    });
  }

  nextJob() {
    const s = this.state;
    if (!s) return null;
    const id = s.id++;

    if (s.randomSampling) {
      const sample = randomUpper();
      return { kind: "sample", id, L: sample.lower, u0: sample.upper, u1: sample.upper + 1 };
    }

    if (s.retryLower.length) {
      const job = s.retryLower.shift();
      return { kind: "lower", id, ...job };
    }

    const family = s.families.find(item => item.retry.length || item.nextU < 65536);
    if (family) {
      const [u0, u1] = family.retry.length
        ? family.retry.shift()
        : [family.nextU, Math.min(65536, family.nextU + s.upperN)];
      if (u1 > family.nextU) family.nextU = u1;
      family.pending++;
      return { kind: "upper", id, family, L: family.L, u0, u1 };
    }

    // Keep a small queue of promising structure layouts while ensuring idle workers have work.
    if (s.families.length > 4 * this.slots.length) return null;
    const L = s.cursor;
    const n = s.lowerN;
    s.cursor = (s.cursor + n) % TWO48;
    return { kind: "lower", id, L, n };
  }

  schedule() {
    if (!this.running || !this.state) return;
    if (this.state.found >= this.state.limit) {
      this.finish("limit");
      return;
    }

    for (const slot of this.slots) {
      if (slot.busy) continue;
      const job = this.nextJob();
      if (!job) continue;
      slot.busy = true;
      slot.job = job;

      if (job.kind === "lower") {
        slot.worker.postMessage({ op: "lower", id: job.id, L: job.L, n: job.n, budget: 350 });
      } else {
        slot.worker.postMessage({ op: "upper", id: job.id, L: job.L, u0: job.u0, u1: job.u1, budget: 350 });
      }
    }
  }

  onWorkerMessage(slot, message) {
    if (!this.running || !this.state) return;
    const s = this.state;
    const job = slot.job;
    if (message?.op === "error") {
      this.fail(new Error(String(message.error || "خطای موتور").split("\n")[0]));
      return;
    }
    if (!job || message.id !== job.id) return;
    slot.busy = false;
    slot.job = null;

    if (job.kind === "lower" && message.op === "lower") {
      const survivors = Array.isArray(message.survivors) ? message.survivors : [];
      const scanned = Math.max(0, Number(message.scanned) || 0);
      s.layoutsScanned += scanned;
      // Structure placement is determined by the lower 48 bits. A rejected layout rules out all 65,536 upper-bit variants;
      // count these separately from seeds actually evaluated by Searcher.evalSeed.
      s.filteredSeeds += Math.max(0, scanned - survivors.length) * 65536;

      for (const L of survivors) {
        let startU = 0;
        if (!s.firstLayoutSeen && L === s.firstLower) {
          startU = s.firstUpper;
          s.firstLayoutSeen = true;
        }
        s.families.push({ L, nextU: startU, retry: [], pending: 0 });
      }

      if (scanned < job.n) {
        s.retryLower.unshift({ L: (job.L + scanned) % TWO48, n: job.n - scanned });
      }
      const factor = Math.min(4, Math.max(0.25, 180 / Math.max(1, message.ms || 1)));
      s.lowerN = Math.max(64, Math.min(1 << 20, Math.round(s.lowerN * factor)));
    } else if (job.kind === "sample" && message.op === "upper") {
      s.checked += Math.max(0, Math.min(job.u1, Number(message.next) || job.u0) - job.u0);
      if (Array.isArray(message.results)) {
        for (const result of message.results) {
          s.found++;
          this.callbacks.onResult?.(result, { partial: s.unsupported.length > 0, unsupported: s.unsupported, skipped: s.skipped });
          if (s.found >= s.limit) break;
        }
      }
    } else if (job.kind === "upper" && message.op === "upper") {
      const family = job.family;
      const next = Math.max(job.u0, Math.min(job.u1, Number(message.next) || job.u0));
      s.checked += next - job.u0;
      family.pending = Math.max(0, family.pending - 1);
      if (next < job.u1) family.retry.unshift([next, job.u1]);

      const factor = Math.min(4, Math.max(0.25, 180 / Math.max(1, message.ms || 1)));
      s.upperN = Math.max(8, Math.min(65536, Math.round(s.upperN * factor)));

      if (Array.isArray(message.results)) {
        for (const result of message.results) {
          s.found++;
          this.callbacks.onResult?.(result, {
            partial: s.unsupported.length > 0,
            unsupported: s.unsupported,
            skipped: s.skipped
          });
          if (s.found >= s.limit) break;
        }
      }

      if (family.nextU >= 65536 && family.pending === 0 && !family.retry.length) {
        s.families = s.families.filter(item => item !== family);
      }
    } else {
      this.fail(new Error("پاسخ موتور با نوع کار درخواستی هماهنگ نبود."));
      return;
    }

    this.stats();
    this.schedule();
  }

  stop(notify = true) {
    const wasActive = this.active || this.running || this.workers.length > 0 || Boolean(this.state);
    this.stopped = true;
    this.running = false;
    this.active = false;
    clearInterval(this.timer);
    this.timer = null;

    for (const cancel of [...this.pendingWaitRejects]) {
      cancel(new Error("جست‌وجو توسط کاربر متوقف شد."));
    }

    for (const worker of this.workers) worker.terminate();
    this.workers = [];
    this.slots = [];

    if (notify && wasActive && !this.finished) {
      this.finished = true;
      this.callbacks.onDone?.("stopped");
    }
  }

  finish(reason) {
    if (this.finished) return;
    this.finished = true;
    this.running = false;
    this.active = false;
    clearInterval(this.timer);
    this.timer = null;
    for (const worker of this.workers) worker.terminate();
    this.workers = [];
    this.slots = [];
    this.callbacks.onDone?.(reason);
  }

  fail(error) {
    const message = error?.message || String(error);
    this.status("خطا: " + message);
    this.finish("error");
    this.callbacks.onError?.(message);
  }
}

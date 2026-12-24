import { loadFinderData } from "https://cdn.jsdelivr.net/gh/mrdarrengriffin/seedcraft@1917f9da741124dc06f651ec2f288be850ca4ed1/demo/finder-api.js";

const TWO48 = 281474976710656;
const WORLD_CANVAS = { width: 1200, height: 760 };

const STRUCTURE_TYPES = {
  village: "village",
  stronghold: "stronghold",
  ruined_portal: "ruined_portal"
};

const BIOME_TYPES = {
  mountain: {
    biomes: ["jagged_peaks", "frozen_peaks", "stony_peaks", "windswept_hills", "windswept_gravelly_hills", "meadow", "grove", "snowy_slopes"],
    fraction: 0.025,
    minimumArea: 2048,
    mode: "area",
    label: "منطقه کوهستانی"
  },
  forest: {
    biomes: ["forest", "birch_forest", "old_growth_birch_forest", "dark_forest", "taiga", "old_growth_pine_taiga", "old_growth_spruce_taiga", "flower_forest", "dappled_forest"],
    fraction: 0.04,
    minimumArea: 3072,
    mode: "area",
    label: "منطقه جنگلی"
  },
  desert: {
    biomes: ["desert", "badlands", "eroded_badlands", "wooded_badlands"],
    fraction: 0.025,
    minimumArea: 2048,
    mode: "area",
    label: "منطقه بیابانی"
  },
  ocean: {
    biomes: ["ocean", "deep_ocean", "cold_ocean", "deep_cold_ocean", "lukewarm_ocean", "deep_lukewarm_ocean", "warm_ocean", "frozen_ocean", "deep_frozen_ocean"],
    fraction: 0.08,
    minimumArea: 8192,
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
  const conditions = [];
  const unsupported = [];
  const skipped = [];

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
      conditions.push({ t: "s", id, s: key, n: 1, r: radius, at: [point.x, point.z] });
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
      if (biomeRule.mode === "near") {
        conditions.push({ t: "b", id, b: biomes, m: "near", r: radius, at: [point.x, point.z] });
      } else {
        const area = Math.max(biomeRule.minimumArea, Math.round(Math.PI * radius * radius * biomeRule.fraction));
        conditions.push({ t: "b", id, b: biomes, m: "area", r: Math.min(2048, radius), a: area, at: [point.x, point.z] });
      }
      return;
    }

    const name = feature.name || feature.type;
    const why = {
      cave: "غار: زیست‌بوم زیرزمینی در این مرحله جست‌وجو نمی‌شود",
      lake: "دریاچه: شکل آبگیر با فیلتر فعلی قابل تأیید نیست",
      island: "جزیره: نیاز به بررسی شکل زمین و ساحل دارد",
      spawn: "اسپاون: فعلاً نشانگر مرجع است و محل اسپاون واقعی را محدود نمی‌کند"
    }[feature.type] || "این نوع مکان هنوز فیلتر دقیق ندارد";
    unsupported.push(name + " (" + why + ")");
  });

  return {
    query: conditions.length ? { t: "all", c: conditions } : null,
    supportedCount: conditions.length,
    unsupported,
    skipped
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
    this.worker = null;
    this.running = false;
    this.stopped = false;
    this.finished = false;
    this.timer = null;
    this.state = null;
    this.active = false;
    this.pendingWaitReject = null;
  }

  status(message) {
    this.callbacks.onStatus?.(message);
  }

  stats() {
    if (!this.state) return;
    this.callbacks.onStats?.({
      checked: this.state.checked,
      found: this.state.found,
      conditions: this.state.conditions,
      unsupported: this.state.unsupported
    });
  }

  async start(features, extent, limit = 5) {
    this.stop(false);
    this.stopped = false;
    this.finished = false;
    this.running = false;
    this.state = null;
    this.active = true;

    const firstSeed = randomSeedParts();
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

      this.status("داده‌های بازی آماده شد؛ در حال راه‌اندازی موتور جست‌وجو…");
      const worker = new Worker(new URL("./engine/seedfinder.worker.js", import.meta.url), { type: "module" });
      this.worker = worker;

      const ready = await this.waitFor(worker, "ready", { op: "init", pack: data.pack });
      if (this.stopped) return;

      const built = makeQuery(features, extent, ready.info || {});
      if (!built.query) {
        throw new Error("هیچ نشانگر قابل جست‌وجویی وجود ندارد. روستا، کوه، جنگل، رودخانه، بیابان، اقیانوس، استرانگ‌هولد یا پورتال خراب را روی نقشه بگذار.");
      }

      await this.waitFor(worker, "query", { op: "query", q: built.query });
      if (this.stopped) return;

      this.state = {
        cursor: firstSeed.lower,
        firstLower: firstSeed.lower,
        firstUpper: firstSeed.upper,
        firstLayoutSeen: false,
        families: [],
        retryLower: [],
        lowerN: 256,
        upperN: 128,
        checked: 0,
        found: 0,
        limit: Math.max(1, Math.min(20, Number(limit) || 5)),
        id: 1,
        busy: false,
        conditions: built.supportedCount,
        unsupported: built.unsupported,
        skipped: built.skipped
      };
      this.running = true;
      this.worker.onmessage = event => this.onWorkerMessage(event.data);
      this.worker.onerror = event => this.fail(new Error(event.message || "خطای worker"));
      this.status(
        "موتور دقیق آماده است. " + built.supportedCount + " شرط قابل بررسی است." +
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
        this.pendingWaitReject = null;
      };
      timeout = setTimeout(() => {
        clean();
        reject(new Error("زمان پاسخ موتور تمام شد. اتصال اینترنت و بارگذاری صفحه را بررسی کن."));
      }, 120000);
      this.pendingWaitReject = error => { clean(); reject(error); };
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

  schedule() {
    if (!this.running || !this.worker || !this.state || this.state.busy) return;
    if (this.state.found >= this.state.limit) {
      this.finish("limit");
      return;
    }

    const s = this.state;
    const id = s.id++;
    s.busy = true;

    if (s.retryLower.length) {
      const job = s.retryLower.shift();
      s.currentJob = { kind: "lower", id, ...job };
      this.worker.postMessage({ op: "lower", id, L: job.L, n: job.n, budget: 350 });
      return;
    }

    const family = s.families[0];
    if (family) {
      const u0 = family.nextU;
      const u1 = Math.min(65536, u0 + s.upperN);
      s.currentJob = { kind: "upper", id, family, u0, u1 };
      this.worker.postMessage({ op: "upper", id, L: family.L, u0, u1, budget: 350 });
      return;
    }

    const L = s.cursor;
    const n = s.lowerN;
    s.cursor = (s.cursor + n) % TWO48;
    s.currentJob = { kind: "lower", id, L, n };
    this.worker.postMessage({ op: "lower", id, L, n, budget: 350 });
  }

  onWorkerMessage(message) {
    if (!this.running || !this.state) return;
    const s = this.state;
    const job = s.currentJob;
    if (message?.op === "error") {
      this.fail(new Error(String(message.error || "خطای موتور").split("\n")[0]));
      return;
    }
    if (!job || message.id !== job.id) return;
    s.busy = false;
    s.currentJob = null;

    if (job.kind === "lower" && message.op === "lower") {
      const survivors = Array.isArray(message.survivors) ? message.survivors : [];
      s.checked += Math.max(0, message.scanned - survivors.length) * 65536;
      for (const L of survivors) {
        let startU = 0;
        if (!s.firstLayoutSeen && L === s.firstLower) {
          startU = s.firstUpper;
          s.firstLayoutSeen = true;
        }
        s.families.push({ L, nextU: startU });
      }
      if (message.scanned < job.n) {
        s.retryLower.unshift({ L: (job.L + message.scanned) % TWO48, n: job.n - message.scanned });
      }
      const factor = Math.min(4, Math.max(0.25, 180 / Math.max(1, message.ms || 1)));
      s.lowerN = Math.max(64, Math.min(1 << 20, Math.round(s.lowerN * factor)));
    } else if (job.kind === "upper" && message.op === "upper") {
      const family = job.family;
      const next = Math.max(job.u0, Math.min(job.u1, Number(message.next) || job.u0));
      s.checked += next - job.u0;
      family.nextU = next;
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
      if (family.nextU >= 65536) s.families.shift();
    } else {
      this.fail(new Error("پاسخ موتور با نوع کار درخواستی هماهنگ نبود."));
      return;
    }

    this.stats();
    this.schedule();
  }

  stop(notify = true) {
    const wasActive = this.active || this.running || Boolean(this.worker) || Boolean(this.state);
    this.stopped = true;
    this.running = false;
    this.active = false;
    clearInterval(this.timer);
    this.timer = null;
    if (this.pendingWaitReject) this.pendingWaitReject(new Error("جست‌وجو توسط کاربر متوقف شد."));
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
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
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.callbacks.onDone?.(reason);
  }

  fail(error) {
    const message = error?.message || String(error);
    this.status("خطا: " + message);
    this.finish("error");
    this.callbacks.onError?.(message);
  }
}

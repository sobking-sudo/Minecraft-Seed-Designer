import { SeedSearchEngine } from "./seed-engine.js";

(() => {
  "use strict";

  const canvas = document.getElementById("map-canvas");
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  const $ = (id) => document.getElementById(id);
  const digits = (value) => new Intl.NumberFormat("fa-IR").format(Math.round(value));
  const types = {
    village: { label: "روستا", emoji: "🏘️", color: "#f2c879" },
    mountain: { label: "کوه", emoji: "⛰️", color: "#d9e0db" },
    forest: { label: "جنگل", emoji: "🌲", color: "#87c77a" },
    lake: { label: "دریاچه", emoji: "💧", color: "#79c6e7" },
    river: { label: "رودخانه", emoji: "🌊", color: "#84cce9" },
    cave: { label: "غار", emoji: "🕳️", color: "#c5a2e8" },
    desert: { label: "بیابان", emoji: "🏜️", color: "#e5c27b" },
    stronghold: { label: "استرانگ‌هولد", emoji: "🏰", color: "#d4a0d8" },
    island: { label: "جزیره", emoji: "🏝️", color: "#8cd5b0" },
    spawn: { label: "اسپاون", emoji: "⭐", color: "#f4e589" },
    ocean: { label: "اقیانوس", emoji: "🌐", color: "#75aee7" },
    ruined_portal: { label: "پورتال خراب", emoji: "🌀", color: "#d7959e" }
  };

  const STORAGE_KEY = "minecraft-seed-designer.v1";
  let features = [];
  let selectedId = null;
  let activeTool = "village";
  let worldExtent = 8000;
  let zoom = 1;
  let showGrid = true;
  let dragId = null;
  let dragMoved = false;
  let pointerStart = null;
  let toastTimer = null;
  let engineResultCount = 0;

  const seedEngine = new SeedSearchEngine({
    onStatus: (message) => { $("engine-status").textContent = message; },
    onStats: (stats) => {
      $("engine-checked").textContent = digits(stats.checked);
      $("engine-filtered").textContent = digits(stats.filtered);
      $("engine-layouts").textContent = digits(stats.layouts);
      $("engine-speed").textContent = digits(stats.speed) + "/ثانیه";
      $("engine-found").textContent = digits(stats.found);
      $("engine-criteria").textContent = digits(stats.conditions);
      const notices = [];
      if (stats.required) notices.push("ضروری: " + digits(stats.required));
      if (stats.preferred) notices.push("ترجیحی: حداقل " + digits(stats.preferredThreshold) + " از " + digits(stats.preferred));
      if (stats.unsupported && stats.unsupported.length) notices.push("قابل بررسی نیست: " + stats.unsupported.join("، "));
      if (stats.skipped && stats.skipped.length) notices.push("اختیاری و نادیده‌گرفته‌شده: " + stats.skipped.join("، "));
      if (!notices.length) notices.push("شرطی برای بررسی ثبت نشده است.");
      $("engine-note").textContent = notices.join(" | ") + " نسل استاندارد Java 26.3 بررسی می‌شود؛ مودهای تغییر‌دهنده‌ی نسل دنیا در نتایج لحاظ نمی‌شوند.";
    },
    onResult: (result, meta) => addEngineResult(result, meta),
    onDone: (reason) => {
      $("engine-start").disabled = false;
      $("engine-stop").disabled = true;
      $("search-seed").disabled = false;
      if (reason === "limit") $("engine-status").textContent = "به تعداد نتیجه‌ی انتخاب‌شده رسیدیم. می‌توانی جست‌وجوی تازه‌ای شروع کنی.";
      else if (reason === "stopped") $("engine-status").textContent = "جست‌وجو متوقف شد. نتیجه‌های پیدا شده باقی مانده‌اند.";
      else if (reason === "error") $("engine-status").textContent = "جست‌وجو به‌دلیل خطا متوقف شد.";
    },
    onError: (message) => { $("engine-status").textContent = "خطا: " + message; }
  });

  function makeId() {
    return "loc-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  }

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && Array.isArray(saved.features)) {
        features = saved.features.filter((item) => item && types[item.type] && Number.isFinite(item.x) && Number.isFinite(item.y));
        worldExtent = [4000, 8000, 16000].includes(saved.worldExtent) ? saved.worldExtent : 8000;
      }
    } catch (error) {
      console.warn("Could not load saved map:", error);
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, worldExtent, features }));
      $("save-status").textContent = "ذخیره خودکار فعال است";
    } catch (error) {
      $("save-status").textContent = "ذخیره‌سازی در دسترس نیست";
    }
  }

  function notify(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2300);
  }

  function hash(x, y) {
    const n = Math.sin(x * 127.1 + y * 311.7 + 21.3) * 43758.5453;
    return n - Math.floor(n);
  }

  function terrainAt(x, y) {
    const nx = x / W;
    const ny = y / H;
    const wave = Math.sin(nx * 8.5 + Math.sin(ny * 9)) * 0.18 +
      Math.cos(ny * 10.5 + Math.cos(nx * 7)) * 0.16 +
      Math.sin((nx + ny) * 15) * 0.08;
    const island = Math.pow((nx - 0.49) / 0.77, 2) + Math.pow((ny - 0.52) / 0.83, 2);
    const value = 0.54 + wave + (0.5 - island) * 0.24 + (hash(Math.floor(x / 45), Math.floor(y / 45)) - 0.5) * 0.09;
    return value;
  }

  function drawTerrain() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#477a83";
    ctx.fillRect(0, 0, W, H);
    const tile = 24;
    for (let y = 0; y < H; y += tile) {
      for (let x = 0; x < W; x += tile) {
        const value = terrainAt(x + tile / 2, y + tile / 2);
        let color;
        if (value < 0.37) color = ["#477d89", "#4b8490", "#568d98"][Math.floor(hash(x, y) * 3)];
        else if (value < 0.43) color = "#6b9b84";
        else if (value > 0.69) color = ["#72965c", "#789b61", "#6f9258"][Math.floor(hash(y, x) * 3)];
        else color = ["#7da86b", "#83ad70", "#79a265", "#86ad73"][Math.floor(hash(x + 13, y + 7) * 4)];
        ctx.fillStyle = color;
        ctx.fillRect(x, y, tile + 1, tile + 1);
      }
    }

    // Soft terrain shading for visual depth only; it is not Minecraft world generation.
    const shade = ctx.createLinearGradient(0, 0, W, H);
    shade.addColorStop(0, "rgba(12,31,20,.17)");
    shade.addColorStop(.5, "rgba(255,255,255,0)");
    shade.addColorStop(1, "rgba(9,24,17,.22)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);

    // Decorative river on the concept map.
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(120, 110);
    ctx.bezierCurveTo(270, 210, 230, 315, 430, 355);
    ctx.bezierCurveTo(590, 390, 610, 500, 835, 465);
    ctx.bezierCurveTo(970, 440, 1040, 535, 1180, 625);
    ctx.strokeStyle = "rgba(75,151,178,.68)";
    ctx.lineWidth = 19;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.strokeStyle = "rgba(166,220,220,.28)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();

    if (showGrid) {
      ctx.save();
      ctx.strokeStyle = "rgba(235,247,218,.15)";
      ctx.lineWidth = 1;
      for (let x = 0; x <= W; x += 40) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
      for (let y = 0; y <= H; y += 40) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      ctx.restore();
    }

    // Subtle edge vignette.
    const vignette = ctx.createRadialGradient(W / 2, H / 2, 180, W / 2, H / 2, 760);
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(1, "rgba(0,0,0,.24)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);
  }

  function getPoint(event) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = W / rect.width;
    const scaleY = H / rect.height;
    return {
      x: Math.max(12, Math.min(W - 12, (event.clientX - rect.left) * scaleX)),
      y: Math.max(12, Math.min(H - 12, (event.clientY - rect.top) * scaleY))
    };
  }

  function mapToWorld(point) {
    return {
      x: Math.round((point.x / W - 0.5) * worldExtent),
      z: Math.round((point.y / H - 0.5) * worldExtent)
    };
  }

  function drawMarker(feature) {
    const type = types[feature.type];
    const isSelected = feature.id === selectedId;
    const radius = Math.max(15, Math.min(25, 16 + (feature.radius || 500) / 230));
    ctx.save();
    if (isSelected) {
      ctx.beginPath();
      ctx.arc(feature.x, feature.y, radius + 10, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(17,29,18,.48)";
      ctx.fill();
      ctx.strokeStyle = "#f3f5c5";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.shadowColor = "rgba(0,0,0,.45)";
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(feature.x, feature.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = isSelected ? "#e5f3d4" : "#18291d";
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 2;
    ctx.strokeStyle = isSelected ? "#243b23" : type.color;
    ctx.stroke();
    ctx.font = "19px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(type.emoji, feature.x, feature.y + 1);
    const label = feature.name || type.label;
    ctx.font = "600 12px Vazirmatn, Tahoma, sans-serif";
    const width = Math.min(180, ctx.measureText(label).width + 18);
    const labelY = feature.y + radius + 7;
    ctx.fillStyle = "rgba(15,26,18,.88)";
    roundRect(feature.x - width / 2, labelY, width, 23, 7);
    ctx.fill();
    ctx.strokeStyle = isSelected ? "#d7edb4" : "rgba(255,255,255,.18)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#f0f5e9";
    ctx.fillText(label, feature.x, labelY + 12);
    ctx.restore();
  }

  function roundRect(x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + width, y, x + width, y + height, radius);
    ctx.arcTo(x + width, y + height, x, y + height, radius);
    ctx.arcTo(x, y + height, x, y, radius);
    ctx.arcTo(x, y, x + width, y, radius);
    ctx.closePath();
  }

  function render() {
    drawTerrain();
    features.forEach(drawMarker);
    $("marker-count").textContent = digits(features.length) + " مکان روی نقشه";
    $("map-scale-label").textContent = "محدوده: " + digits(worldExtent) + " بلوک";
    $("summary-list").innerHTML = "";
    if (!features.length) {
      const empty = document.createElement("div");
      empty.className = "empty-summary";
      empty.textContent = "هنوز مکانی اضافه نشده است. از ابزارهای سمت راست استفاده کن.";
      $("summary-list").appendChild(empty);
    } else {
      features.slice(0, 12).forEach((feature) => {
        const chip = document.createElement("div");
        chip.className = "summary-chip";
        const icon = document.createElement("span");
        icon.textContent = types[feature.type].emoji;
        const label = document.createElement("span");
        label.textContent = feature.name || types[feature.type].label;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "×";
        remove.title = "حذف مکان";
        remove.addEventListener("click", () => removeFeature(feature.id));
        chip.append(icon, label, remove);
        chip.addEventListener("click", (event) => {
          if (event.target !== remove) selectFeature(feature.id);
        });
        $("summary-list").appendChild(chip);
      });
      if (features.length > 12) {
        const more = document.createElement("span");
        more.className = "summary-chip";
        more.textContent = "+" + digits(features.length - 12) + " مکان دیگر";
        $("summary-list").appendChild(more);
      }
    }
    updateInspector();
  }

  function activeFeature() {
    return features.find((feature) => feature.id === selectedId) || null;
  }

  function selectFeature(id) {
    selectedId = id;
    render();
  }

  function updateInspector() {
    const feature = activeFeature();
    $("inspector-empty").classList.toggle("hidden", Boolean(feature));
    $("inspector-form").classList.toggle("hidden", !feature);
    if (!feature) return;
    const type = types[feature.type];
    $("selected-emoji").textContent = type.emoji;
    $("selected-type").textContent = type.label;
    $("feature-name").value = feature.name || type.label;
    const coords = mapToWorld({ x: feature.x, y: feature.y });
    $("coordinate-x").textContent = digits(coords.x);
    $("coordinate-z").textContent = digits(coords.z);
    $("feature-radius").value = feature.radius || 500;
    $("radius-value").textContent = digits(feature.radius || 500);
    $("feature-priority").value = feature.priority || "required";
  }

  function addFeature(point) {
    const type = types[activeTool] ? activeTool : "village";
    const feature = {
      id: makeId(),
      type,
      x: point.x,
      y: point.y,
      name: types[type].label,
      radius: 500,
      priority: "required"
    };
    features.push(feature);
    selectedId = feature.id;
    save();
    render();
    notify(types[type].label + " به نقشه اضافه شد");
  }

  function removeFeature(id) {
    features = features.filter((feature) => feature.id !== id);
    if (selectedId === id) selectedId = null;
    save();
    render();
    notify("مکان حذف شد");
  }

  function findFeature(point) {
    let best = null;
    let bestDistance = 32;
    for (const feature of features) {
      const distance = Math.hypot(feature.x - point.x, feature.y - point.y);
      if (distance < bestDistance) { best = feature; bestDistance = distance; }
    }
    return best;
  }

  function exportBlueprint() {
    const blueprint = {
      application: "Minecraft Seed Designer",
      formatVersion: 1,
      target: { edition: "Java", minecraftVersion: $("world-version").value, loader: "Forge" },
      worldExtentBlocks: worldExtent,
      mapCanvas: { width: W, height: H, note: "Coordinates are proportional planning coordinates, not verified world-generation results." },
      locations: features.map((feature) => {
        const coords = mapToWorld({ x: feature.x, y: feature.y });
        return {
          id: feature.id,
          type: feature.type,
          name: feature.name || types[feature.type].label,
          x: coords.x,
          z: coords.z,
          radiusBlocks: Number(feature.radius) || 500,
          priority: feature.priority || "required"
        };
      }),
      generationEngine: {
        status: "not-connected",
        note: "This file is a design specification. No Minecraft seed has been searched or verified."
      }
    };
    const blob = new Blob([JSON.stringify(blueprint, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "minecraft-seed-blueprint.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return blueprint;
  }

  function openModal(message) {
    $("modal-message").textContent = message;
    $("info-modal").classList.remove("hidden");
  }

  $("tool-grid").addEventListener("click", (event) => {
    const button = event.target.closest("[data-tool]");
    if (!button) return;
    activeTool = button.dataset.tool;
    document.querySelectorAll(".tool").forEach((tool) => tool.classList.toggle("active", tool === button));
    notify("ابزار " + types[activeTool].label + " انتخاب شد");
  });

  canvas.addEventListener("pointerdown", (event) => {
    const point = getPoint(event);
    const hit = findFeature(point);
    if (hit) {
      selectedId = hit.id;
      dragId = hit.id;
      dragMoved = false;
      pointerStart = point;
      canvas.setPointerCapture(event.pointerId);
      render();
    } else {
      addFeature(point);
      dragId = null;
    }
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!dragId) return;
    const point = getPoint(event);
    if (pointerStart && Math.hypot(point.x - pointerStart.x, point.y - pointerStart.y) > 2) dragMoved = true;
    const feature = features.find((item) => item.id === dragId);
    if (!feature) return;
    feature.x = point.x;
    feature.y = point.y;
    render();
  });

  function endDrag() {
    if (dragId && dragMoved) save();
    dragId = null;
    pointerStart = null;
    dragMoved = false;
  }
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("lostpointercapture", endDrag);

  $("feature-name").addEventListener("input", (event) => {
    const feature = activeFeature();
    if (!feature) return;
    feature.name = event.target.value.slice(0, 40);
    save();
    render();
    $("feature-name").focus();
    $("feature-name").setSelectionRange(event.target.value.length, event.target.value.length);
  });
  $("feature-radius").addEventListener("input", (event) => {
    const feature = activeFeature();
    if (!feature) return;
    feature.radius = Number(event.target.value);
    $("radius-value").textContent = digits(feature.radius);
    save();
    render();
  });
  $("feature-priority").addEventListener("change", (event) => {
    const feature = activeFeature();
    if (!feature) return;
    feature.priority = event.target.value;
    save();
  });
  $("delete-feature").addEventListener("click", () => {
    if (selectedId) removeFeature(selectedId);
  });
  $("duplicate-feature").addEventListener("click", () => {
    const feature = activeFeature();
    if (!feature) return;
    const copy = { ...feature, id: makeId(), x: Math.min(W - 30, feature.x + 55), y: Math.min(H - 45, feature.y + 45), name: (feature.name || types[feature.type].label) + " ۲" };
    features.push(copy);
    selectedId = copy.id;
    save();
    render();
    notify("یک کپی ساخته شد");
  });
  $("world-size").addEventListener("change", (event) => {
    worldExtent = Number(event.target.value);
    save();
    render();
  });
  $("toggle-grid").addEventListener("click", () => {
    showGrid = !showGrid;
    $("toggle-grid").classList.toggle("active", showGrid);
    render();
  });
  function setZoom(next) {
    zoom = Math.max(0.75, Math.min(1.5, next));
    $("zoom-label").textContent = digits(zoom * 100) + "٪";
    canvas.style.width = (zoom * 100) + "%";
    canvas.style.marginInline = zoom > 1 ? "auto" : "0";
  }
  $("zoom-in").addEventListener("click", () => setZoom(zoom + 0.1));
  $("zoom-out").addEventListener("click", () => setZoom(zoom - 0.1));
  $("zoom-reset").addEventListener("click", () => setZoom(1));
  $("reset-view").addEventListener("click", () => { setZoom(1); showGrid = true; $("toggle-grid").classList.add("active"); render(); });
  $("clear-map").addEventListener("click", () => {
    if (!features.length) { notify("نقشه از قبل خالی است"); return; }
    if (!window.confirm("همه مکان‌های قرارگرفته روی نقشه حذف شوند؟")) return;
    features = [];
    selectedId = null;
    save();
    render();
    notify("نقشه پاک شد");
  });
  $("export-json").addEventListener("click", () => {
    exportBlueprint();
    notify("فایل JSON طرح دانلود شد");
  });
  function addEngineResult(result, meta) {
    engineResultCount++;
    const card = document.createElement("article");
    card.className = "engine-result-card";

    const top = document.createElement("div");
    top.className = "engine-result-top";
    const seed = document.createElement("code");
    seed.className = "engine-seed-value";
    seed.textContent = String(result.seed);
    const copy = document.createElement("button");
    copy.type = "button";
    copy.className = "button button-outline engine-copy";
    copy.textContent = "کپی سید";
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(String(result.seed));
        copy.textContent = "کپی شد";
        setTimeout(() => { copy.textContent = "کپی سید"; }, 1200);
      } catch {
        copy.textContent = "کپی نشد";
      }
    });
    top.append(seed, copy);
    card.appendChild(top);

    const versionNote = document.createElement("p");
    versionNote.className = "engine-result-version";
    versionNote.textContent = "نسخهٔ محاسبه: Minecraft Java 26.3 وانیلا؛ مختصات ساختار از نقطهٔ رسمی /locate گرفته شده‌اند. اگر نسخه یا مودهای worldgen دنیایت متفاوت باشد، نتیجه تضمین نمی‌شود.";
    card.appendChild(versionNote);

    const spawn = document.createElement("p");
    spawn.className = "engine-result-spawn";
    if (Array.isArray(result.spawn)) {
      const sx = Number(result.spawn[0]);
      const sz = Number(result.spawn[1]);
      spawn.textContent = "اسپاون جهان: X " + digits(sx) + " ، Z " + digits(sz);
      const spawnActions = document.createElement("span");
      spawnActions.className = "engine-result-actions";
      const copySpawn = document.createElement("button");
      copySpawn.type = "button";
      copySpawn.className = "button button-outline engine-copy";
      copySpawn.textContent = "کپی مختصات اسپاون";
      copySpawn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(String(sx) + " " + String(sz));
          copySpawn.textContent = "کپی شد";
          setTimeout(() => { copySpawn.textContent = "کپی مختصات اسپاون"; }, 1200);
        } catch { copySpawn.textContent = "کپی نشد"; }
      });
      const tpSpawn = document.createElement("button");
      tpSpawn.type = "button";
      tpSpawn.className = "button button-outline engine-copy";
      tpSpawn.textContent = "تلپورت به اسپاون";
      tpSpawn.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText("/execute in minecraft:overworld run tp @s " + sx + " ~ " + sz);
          tpSpawn.textContent = "کپی شد";
          setTimeout(() => { tpSpawn.textContent = "تلپورت به اسپاون"; }, 1200);
        } catch { tpSpawn.textContent = "کپی نشد"; }
      });
      spawnActions.append(copySpawn, tpSpawn);
      spawn.appendChild(spawnActions);
    } else {
      spawn.textContent = "مختصات اسپاون در پاسخ موتور موجود نیست.";
    }
    card.appendChild(spawn);

    const list = document.createElement("ul");
    list.className = "engine-result-items";
    (result.items || []).forEach((item) => {
      const row = document.createElement("li");
      row.className = "engine-result-location";
      const isBiome = item.kind === "biome";
      const rawLabel = isBiome
        ? (item.biome || item.label || "زیست‌بوم")
        : (item.label || item.id || "ساختار");
      const label = String(rawLabel).replace(/^minecraft:/, "").replaceAll("_", " ");
      // Keep the engine's exact block coordinates; rounding can move a marker to a neighbouring block.
      const x = Number(item.x);
      const z = Number(item.z);
      const validCoords = Number.isFinite(x) && Number.isFinite(z);
      const dim = ["overworld", "nether", "end"].includes(item.dim) ? item.dim : "overworld";
      const details = document.createElement("span");
      const extraInfo = item.kind === "structure" && Number.isFinite(Number(item.d))
        ? " · فاصله از نشانگر: " + digits(item.d) + " بلوک"
        : item.kind === "biome" && Number.isFinite(Number(item.area))
          ? " · مساحت نمونه‌گیری‌شده: حدود " + digits(item.area) + " بلوک مربع"
          : item.kind === "biome" && Number(item.d) === 0
            ? " · زیست‌بوم در مختصات دقیق نشانگر تأیید شد"
            : "";
      details.textContent = label + (validCoords
        ? " · X " + digits(x) + " · Z " + digits(z)
        : " · مختصات نامعتبر") +
        (item.kind === "structure" ? " · نقطهٔ شروع ساختار" : " · نقطهٔ نمونه‌برداری زیست‌بوم") + extraInfo;
      row.appendChild(details);

      if (validCoords) {
        const actions = document.createElement("span");
        actions.className = "engine-result-actions";
        const copyCoords = document.createElement("button");
        copyCoords.type = "button";
        copyCoords.className = "button button-outline engine-copy";
        copyCoords.textContent = "کپی مختصات";
        copyCoords.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(String(x) + " " + String(z));
            copyCoords.textContent = "کپی شد";
            setTimeout(() => { copyCoords.textContent = "کپی مختصات"; }, 1200);
          } catch { copyCoords.textContent = "کپی نشد"; }
        });

        const tp = document.createElement("button");
        tp.type = "button";
        tp.className = "button button-outline engine-copy";
        tp.textContent = "کپی دستور تلپورت";
        tp.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText("/execute in minecraft:" + dim + " run tp @s " + x + " ~ " + z);
            tp.textContent = "کپی شد";
            setTimeout(() => { tp.textContent = "کپی دستور تلپورت"; }, 1200);
          } catch { tp.textContent = "کپی نشد"; }
        });
        actions.append(copyCoords, tp);

        if (isBiome) {
          const locateBiome = document.createElement("button");
          locateBiome.type = "button";
          locateBiome.className = "button button-outline engine-copy";
          locateBiome.textContent = "کپی /locate biome";
          locateBiome.addEventListener("click", async () => {
            try {
              const biomeId = String(item.biome || item.label || "").split("/")[0].replace(/^minecraft:/, "");
              await navigator.clipboard.writeText("/locate biome minecraft:" + biomeId);
              locateBiome.textContent = "کپی شد";
              setTimeout(() => { locateBiome.textContent = "کپی /locate biome"; }, 1200);
            } catch { locateBiome.textContent = "کپی نشد"; }
          });
          actions.appendChild(locateBiome);
        } else {
          const locate = document.createElement("button");
          locate.type = "button";
          locate.className = "button button-outline engine-copy";
          locate.textContent = "کپی /locate";
          locate.addEventListener("click", async () => {
            try {
              const structureId = String(item.id || "minecraft:village");
              await navigator.clipboard.writeText("/locate structure " + (structureId.includes(":") ? structureId : "minecraft:" + structureId));
              locate.textContent = "کپی شد";
              setTimeout(() => { locate.textContent = "کپی /locate"; }, 1200);
            } catch { locate.textContent = "کپی نشد"; }
          });
          actions.appendChild(locate);
        }
        row.appendChild(actions);
      }
      list.appendChild(row);
    });
    if (list.children.length) card.appendChild(list);

    if (result.score) {
      const score = document.createElement("p");
      score.className = "engine-result-score";
      score.textContent = "امتیاز مکان‌های ترجیحی: " + digits(result.score.got) + " از " + digits(result.score.of);
      card.appendChild(score);
    }

    if (meta && meta.partial) {
      const partial = document.createElement("p");
      partial.className = "engine-result-partial";
      partial.textContent = "این نتیجه کامل نیست؛ این نشانگرها بررسی نشده‌اند: " + (meta.unsupported || []).join("، ") + (meta.skipped?.length ? " | نشانگرهای اختیاری نادیده گرفته شدند: " + meta.skipped.join("، ") : "");
      card.appendChild(partial);
    }
    $("engine-results").prepend(card);
    $("engine-found").textContent = digits(engineResultCount);
  }

  async function startEngineSearch() {
    $("engine-panel").classList.remove("hidden");
    $("engine-panel").scrollIntoView({ behavior: "smooth", block: "nearest" });
    $("engine-results").replaceChildren();
    engineResultCount = 0;
    $("engine-checked").textContent = digits(0);
    $("engine-filtered").textContent = digits(0);
    $("engine-layouts").textContent = digits(0);
    $("engine-speed").textContent = digits(0) + "/ثانیه";
    $("engine-found").textContent = digits(0);
    $("engine-criteria").textContent = digits(0);
    $("engine-start").disabled = true;
    $("engine-stop").disabled = false;
    $("search-seed").disabled = true;
    $("engine-status").textContent = "در حال شروع موتور…";
    try {
      await seedEngine.start(features.map((feature) => ({ ...feature })), worldExtent, Number($("engine-limit").value), Number($("engine-threads").value));
    } catch (error) {
      $("engine-start").disabled = false;
      $("engine-stop").disabled = true;
      $("search-seed").disabled = false;
      $("engine-status").textContent = "خطا: " + (error?.message || String(error));
    }
  }

  $("search-seed").addEventListener("click", () => {
    save();
    startEngineSearch();
  });
  $("engine-require-all").addEventListener("click", () => {
    if (!features.length) { notify("هنوز نشانگری روی نقشه نیست"); return; }
    features.forEach(feature => { feature.priority = "required"; });
    save();
    render();
    notify("همه نشانگرها ضروری شدند؛ همه باید در سید وجود داشته باشند.");
  });
  $("engine-start").addEventListener("click", startEngineSearch);
  $("engine-stop").addEventListener("click", () => seedEngine.stop());
  $("modal-close").addEventListener("click", () => $("info-modal").classList.add("hidden"));
  $("modal-confirm").addEventListener("click", () => $("info-modal").classList.add("hidden"));
  $("info-modal").addEventListener("click", (event) => {
    if (event.target === $("info-modal")) $("info-modal").classList.add("hidden");
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") $("info-modal").classList.add("hidden");
    if ((event.key === "Delete" || event.key === "Backspace") && selectedId && !["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) {
      removeFeature(selectedId);
    }
  });

  load();
  $("world-size").value = String(worldExtent);
  render();
  setZoom(1);
})();
/* NOAA CDP RO dashboard: fills .cdp-chart containers from _static/cdp/data.json.
 * Requires ECharts (loaded from CDN in conf.py). The site is light-only. */
(function () {
  "use strict";

  // Light only: drop a colour mode a visitor may have saved before the switch was removed.
  try {
    if (localStorage._theme && localStorage._theme !== "light") localStorage.removeItem("_theme");
  } catch (e) {}
  if (typeof window.setColorMode === "function") window.setColorMode("light");

  const SCRIPT_SRC = document.currentScript && document.currentScript.src;
  const DATA_URL = new URL("cdp/data.json", SCRIPT_SRC || window.location.href).href;
  const fmt = (n) => (n == null ? "–" : n.toLocaleString("en-US"));
  const charts = [];
  let data = null;

  function css(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function theme() {
    return {
      text: css("--cdp-text"),
      text2: css("--cdp-text-2"),
      grid: css("--cdp-grid"),
      surface: css("--cdp-surface"),
      quota: css("--cdp-quota"),
      avg: css("--cdp-avg"),
      series: (id) => css(`--cdp-series-${id}`) || css("--cdp-text-2"),
    };
  }

  // ---- data helpers -------------------------------------------------------
  function sliceDays(nDays) {
    const total = data.days.length;
    const start = nDays > 0 ? Math.max(0, total - nDays) : 0;
    return {
      days: data.days.slice(start),
      vendors: data.vendors.map((v) => ({
        ...v,
        counts: v.counts.slice(start),
        sats: v.sats.slice(start),
        status: v.status.slice(start),
        quota: v.quota.slice(start),
      })),
    };
  }

  // Vendors with any contract or any data in the window (keeps colours fixed per vendor).
  function activeVendors(vendors) {
    return vendors.filter((v) => v.counts.some((c) => c != null) || v.quota.some((q) => q != null));
  }

  function movingAverage(values, win) {
    return values.map((_, i) => {
      const w = values.slice(Math.max(0, i - win + 1), i + 1).filter((x) => x != null);
      return w.length >= Math.min(win, i + 1) - 1 && w.length ? Math.round(w.reduce((a, b) => a + b, 0) / w.length) : null;
    });
  }

  function statusLabel(s) {
    return { ok: "published", missing: "not published yet", error: "fetch failed", none: "not checked" }[s] || s;
  }

  function latestIndex() {
    for (let i = data.days.length - 1; i >= 0; i--) {
      if (data.vendors.some((v) => v.status[i] === "ok")) return i;
    }
    return -1;
  }

  // ---- daily / weekly views ---------------------------------------------------
  // A zoomable chart shows daily bars until the visible range passes ~6 months,
  // then weekly means (Monday-start UTC weeks), so bars never shrink to hairlines.
  const WEEKLY_ABOVE_DAYS = 183;
  const DEFAULT_WINDOW_DAYS = 90;
  const ZOOMABLE_ABOVE_DAYS = 120;
  const THIN_BARS_ABOVE = 120; // no spacer borders when this many bars are visible

  const DAY_MS = 86400000;
  const toMs = (iso) => Date.parse(iso + "T00:00:00Z");
  const toIso = (ms) => new Date(ms).toISOString().slice(0, 10);
  const spanDays = (a, b) => Math.round((toMs(b) - toMs(a)) / DAY_MS) + 1;
  const weekStart = (iso) => {
    const ms = toMs(iso);
    return toIso(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY_MS);
  };

  function dailyView(nDays) {
    const v = sliceDays(nDays);
    // Drop trailing days that no vendor has published yet (CDAAC lag).
    let end = v.days.length;
    while (end > 0 && !v.vendors.some((x) => x.counts[end - 1] != null)) end--;
    const cut = (arr) => arr.slice(0, end);
    return {
      granularity: "day",
      days: cut(v.days),
      ends: cut(v.days),
      vendors: v.vendors.map((x) => ({ ...x, counts: cut(x.counts), sats: cut(x.sats), status: cut(x.status), quota: cut(x.quota) })),
    };
  }

  // Weekly mean of published profiles per day. A 404 day ("missing") counts as 0,
  // a day whose fetch failed or was never checked is left out of the denominator.
  function weeklyCount(v, idx) {
    if (!idx.some((i) => v.counts[i] != null)) return null;
    const known = idx.filter((i) => v.counts[i] != null || v.status[i] === "missing");
    return Math.round(known.reduce((a, i) => a + (v.counts[i] || 0), 0) / known.length);
  }

  // Weekly mean of the contracted quantity; days without a contract count as 0.
  function weeklyQuota(v, idx) {
    if (!idx.some((i) => v.quota[i] != null)) return null;
    return Math.round(idx.reduce((a, i) => a + (v.quota[i] || 0), 0) / idx.length);
  }

  function weeklyView(daily) {
    const groups = [];
    daily.days.forEach((d, i) => {
      const w = weekStart(d);
      if (!groups.length || groups[groups.length - 1].start !== w) groups.push({ start: w, idx: [] });
      groups[groups.length - 1].idx.push(i);
    });
    return {
      granularity: "week",
      days: groups.map((g) => g.start),
      ends: groups.map((g) => daily.days[g.idx[g.idx.length - 1]]),
      vendors: daily.vendors.map((v) => ({
        ...v,
        counts: groups.map((g) => weeklyCount(v, g.idx)),
        quota: groups.map((g) => weeklyQuota(v, g.idx)),
        sats: groups.map((g) => {
          const xs = g.idx.map((i) => v.sats[i]).filter((x) => x != null);
          return xs.length ? Math.round((10 * xs.reduce((a, b) => a + b, 0)) / xs.length) / 10 : null;
        }),
        nOk: groups.map((g) => g.idx.filter((i) => v.counts[i] != null).length),
        nDays: groups.map((g) => g.idx.length),
        status: groups.map((g) => (g.idx.some((i) => v.counts[i] != null) ? "ok" : v.status[g.idx[g.idx.length - 1]])),
      })),
    };
  }

  // Index of the bar that contains an ISO date.
  function indexOf(view, iso) {
    for (let i = 0; i < view.days.length; i++) if (iso <= view.ends[i]) return i;
    return view.days.length - 1;
  }

  function periodLabel(view, i) {
    if (view.granularity === "day") return view.days[i];
    return `Week of ${view.days[i]} – ${view.ends[i]}`;
  }

  // ---- shared chart options -----------------------------------------------
  function baseOption(t, view) {
    return {
      animation: false,
      textStyle: { color: t.text, fontFamily: "inherit" },
      grid: { left: 8, right: 40, top: 48, bottom: 24, containLabel: true },
      legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 12, itemHeight: 12, textStyle: { color: t.text } },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "line", lineStyle: { color: t.text2 } },
        backgroundColor: t.surface,
        borderColor: t.grid,
        textStyle: { color: t.text },
      },
      xAxis: {
        type: "category",
        data: view.days,
        axisLine: { lineStyle: { color: t.grid } },
        axisTick: { show: false },
        axisLabel: { color: t.text2, hideOverlap: true, alignMinLabel: "left", alignMaxLabel: "right" },
      },
      yAxis: {
        type: "value",
        name: view.granularity === "week" ? "profiles / day (weekly mean)" : "profiles / day",
        nameTextStyle: { color: t.text2, align: "left" },
        axisLabel: { color: t.text2, formatter: (v) => fmt(v) },
        splitLine: { lineStyle: { color: t.grid } },
      },
    };
  }

  function quotaSeries(t, name, values) {
    return {
      name,
      type: "line",
      step: "middle",
      data: values,
      symbol: "none",
      connectNulls: false,
      lineStyle: { color: t.quota, width: 2, type: "dashed" },
      itemStyle: { color: t.quota },
      z: 5,
    };
  }

  // Draws a chart that switches between daily and weekly bars as the zoom window changes.
  // build(view, visibleBars) returns the ECharts option for that view.
  function zoomChart(el, build) {
    const daily = dailyView(+el.dataset.days);
    const weekly = weeklyView(daily);
    const n = daily.days.length;
    const zoomable = n > ZOOMABLE_ABOVE_DAYS;
    let lo = daily.days[zoomable ? Math.max(0, n - DEFAULT_WINDOW_DAYS) : 0];
    let hi = daily.days[n - 1];
    let view = null;

    const chart = draw(el, {});
    if (!chart) return;

    function apply() {
      view = spanDays(lo, hi) > WEEKLY_ABOVE_DAYS ? weekly : daily;
      const a = indexOf(view, lo);
      const b = indexOf(view, hi);
      const opt = build(view, b - a + 1);
      if (zoomable) {
        opt.grid.bottom = 56;
        opt.dataZoom = [
          { type: "slider", bottom: 8, height: 20, startValue: a, endValue: b, labelFormatter: (i) => view.days[i] || "" },
          { type: "inside", startValue: a, endValue: b, zoomOnMouseWheel: "ctrl", moveOnMouseWheel: false },
        ];
      }
      chart.setOption(opt, true);
    }
    apply();

    if (zoomable) {
      let timer;
      chart.on("datazoom", () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          const dz = chart.getOption().dataZoom[0];
          const last = view.days.length - 1;
          const a = Math.max(0, Math.round((dz.start / 100) * last));
          const b = Math.min(last, Math.round((dz.end / 100) * last));
          lo = view.days[a];
          hi = view.ends[b];
          const want = spanDays(lo, hi) > WEEKLY_ABOVE_DAYS ? "week" : "day";
          if (want !== view.granularity) apply();
        }, 200);
      });
    }
  }

  // ---- renderers ----------------------------------------------------------
  function renderSummary(el) {
    const i = latestIndex();
    if (i < 0) return empty(el);
    const day = data.days[i];
    const tiles = activeVendors(data.vendors).map((v) => {
      const c = v.counts[i];
      const q = v.quota[i];
      const avg7 = movingAverage(v.counts.slice(Math.max(0, i - 6), i + 1), 7).pop();
      const pct = c != null && q ? Math.round((100 * c) / q) : null;
      const sub = q ? `contracted ${fmt(q)}${pct != null ? ` · ${pct}%` : ""}` : "no contract on this date";
      const state = v.status[i] === "ok" ? "" : `<p class="cdp-tile-state">⚠ ${statusLabel(v.status[i])}</p>`;
      return `<div class="cdp-tile">
        <p class="cdp-tile-name"><span class="cdp-swatch" style="background:var(--cdp-series-${v.id})"></span>${v.short}</p>
        <p class="cdp-tile-value">${fmt(c)}</p>
        <p class="cdp-tile-sub">${sub}</p>
        <p class="cdp-tile-sub">7-day mean ${fmt(avg7)}</p>
        <p class="cdp-tile-sub">${v.sats[i] != null ? `from ${v.sats[i]} satellite${v.sats[i] === 1 ? "" : "s"}` : "satellites: –"}</p>${state}
      </div>`;
    });
    const total = data.vendors.reduce((a, v) => a + (v.counts[i] || 0), 0);
    el.innerHTML = `<p class="cdp-meta">UTC day <strong>${day}</strong> · ${fmt(total)} profiles in total · file type <code>${data.product}</code> · updated ${data.generated_at.replace("T", " ").replace("Z", " UTC")}</p>
      <div class="cdp-tiles">${tiles.join("")}</div>`;
  }

  function cellValue(view, v, i) {
    if (v.counts[i] == null) return statusLabel(v.status[i]);
    if (view.granularity === "week" && v.nOk[i] < v.nDays[i]) return `${fmt(v.counts[i])} <span class="cdp-dim">(${v.nOk[i]}/${v.nDays[i]} d)</span>`;
    return fmt(v.counts[i]);
  }

  function renderStacked(el, t) {
    zoomChart(el, (view, visible) => {
      const act = activeVendors(view.vendors);
      const thin = visible > THIN_BARS_ABOVE;
      const totalQuota = view.days.map((_, i) => {
        const qs = act.map((v) => v.quota[i]).filter((q) => q != null);
        return qs.length ? qs.reduce((a, b) => a + b, 0) : null;
      });
      const opt = baseOption(t, view);
      opt.series = act.map((v) => ({
        name: v.short,
        type: "bar",
        stack: "ro",
        data: v.counts,
        barMaxWidth: 24,
        barCategoryGap: thin ? "10%" : "20%",
        itemStyle: { color: t.series(v.id), borderColor: t.surface, borderWidth: thin ? 0 : 1 },
        emphasis: { focus: "series" },
      }));
      opt.series.push(quotaSeries(t, "Contracted total", totalQuota));
      opt.tooltip.formatter = (items) => {
        const i = items[0].dataIndex;
        const rows = act.map((v) => `<tr><td><span class="cdp-swatch" style="background:${t.series(v.id)}"></span>${v.short}</td><td class="num">${cellValue(view, v, i)}</td></tr>`);
        const tot = act.reduce((a, v) => a + (v.counts[i] || 0), 0);
        rows.push(`<tr class="cdp-tt-total"><td>Total</td><td class="num">${fmt(tot)}</td></tr>`);
        if (totalQuota[i] != null) rows.push(`<tr><td>Contracted</td><td class="num">${fmt(totalQuota[i])}</td></tr>`);
        const note = view.granularity === "week" ? '<p class="cdp-dim" style="margin:4px 0 0">Mean profiles per day over the week</p>' : "";
        return `<strong>${periodLabel(view, i)}</strong><table class="cdp-tt">${rows.join("")}</table>${note}`;
      };
      return opt;
    });
  }

  function renderVendor(el, t) {
    const probe = dailyView(+el.dataset.days).vendors.find((x) => x.id === el.dataset.vendor);
    if (!probe) return (el.innerHTML = `<p class="cdp-empty">Unknown vendor “${el.dataset.vendor}”.</p>`);
    if (!probe.counts.some((c) => c != null) && !probe.quota.some((q) => q != null)) return empty(el, "No published data or contract for this vendor yet.");
    zoomChart(el, (view, visible) => {
      const v = view.vendors.find((x) => x.id === el.dataset.vendor);
      const weekly = view.granularity === "week";
      const thin = visible > THIN_BARS_ABOVE;
      const avg = weekly ? null : movingAverage(v.counts, 7);
      const opt = baseOption(t, view);
      opt.tooltip.formatter = (items) => {
        const i = items[0].dataIndex;
        const c = v.counts[i];
        const lines = [`<strong>${periodLabel(view, i)}</strong>`, `${weekly ? "Weekly mean" : "Published"}: ${cellValue(view, v, i)}`];
        if (avg && avg[i] != null) lines.push(`7-day mean: ${fmt(avg[i])}`);
        if (v.quota[i] != null) lines.push(`Contracted: ${fmt(v.quota[i])}${c != null ? ` (${Math.round((100 * c) / v.quota[i])}%)` : ""}`);
        return lines.join("<br>");
      };
      opt.series = [
        {
          name: weekly ? "Weekly mean" : "Published",
          type: "bar",
          data: v.counts,
          barMaxWidth: 24,
          barCategoryGap: thin ? "10%" : "20%",
          itemStyle: { color: t.series(v.id), borderRadius: thin ? 0 : [4, 4, 0, 0] },
        },
      ];
      if (avg) opt.series.push({ name: "7-day mean", type: "line", data: avg, symbol: "none", lineStyle: { color: t.avg, width: 2 }, itemStyle: { color: t.avg } });
      opt.series.push(quotaSeries(t, "Contracted", v.quota));
      return opt;
    });
  }

  function renderSatellites(el, t) {
    const only = el.dataset.vendor;
    const pick = (vs) => activeVendors(vs).filter((v) => (!only || v.id === only) && v.sats.some((x) => x != null));
    if (!pick(dailyView(+el.dataset.days).vendors).length) return empty(el, "No satellite counts yet.");
    zoomChart(el, (view) => {
      const act = pick(view.vendors);
      const weekly = view.granularity === "week";
      const opt = baseOption(t, view);
      opt.yAxis.name = weekly ? "satellites (weekly mean)" : "satellites with published profiles";
      opt.yAxis.minInterval = 1;
      opt.yAxis.axisLabel.formatter = (v) => v;
      opt.series = act.map((v) => ({
        name: v.short,
        type: "line",
        step: weekly ? false : "middle",
        data: v.sats,
        symbol: "none",
        connectNulls: false,
        lineStyle: { color: t.series(v.id), width: 2 },
        itemStyle: { color: t.series(v.id) },
      }));
      if (act.length === 1) opt.legend.show = false;
      opt.tooltip.formatter = (items) => {
        const i = items[0].dataIndex;
        const rows = act.map((v) => `<tr><td><span class="cdp-swatch" style="background:${t.series(v.id)}"></span>${v.short}</td><td class="num">${v.sats[i] == null ? "–" : v.sats[i]}</td><td class="num cdp-dim">${v.counts[i] == null ? "" : fmt(v.counts[i]) + " profiles"}</td></tr>`);
        return `<strong>${periodLabel(view, i)}</strong><table class="cdp-tt">${rows.join("")}</table>`;
      };
      return opt;
    });
  }

  function renderTable(el) {
    const { days, vendors } = sliceDays(+el.dataset.days || 14);
    if (!days.length) return empty(el);
    let act = activeVendors(vendors);
    if (el.dataset.vendor) act = act.filter((v) => v.id === el.dataset.vendor);
    if (!act.length) return empty(el, "No published data or contract for this vendor yet.");
    const head = `<tr><th>UTC date</th>${act.map((v) => `<th class="num">${v.short}</th>`).join("")}${act.length > 1 ? '<th class="num">Total</th>' : '<th class="num">Satellites</th>'}</tr>`;
    const body = days
      .map((d, i) => {
        const cells = act.map((v) => {
          const c = v.counts[i];
          const q = v.quota[i];
          if (c == null) return `<td class="num cdp-dim">${statusLabel(v.status[i])}</td>`;
          return `<td class="num">${fmt(c)}${q ? ` <span class="cdp-dim">/ ${fmt(q)}</span>` : ""}</td>`;
        });
        const tot = act.reduce((a, v) => a + (v.counts[i] || 0), 0);
        return `<tr><td>${d}</td>${cells.join("")}${act.length > 1 ? `<td class="num">${fmt(tot)}</td>` : `<td class="num">${act[0].sats[i] == null ? "–" : act[0].sats[i]}</td>`}</tr>`;
      })
      .reverse()
      .join("");
    el.innerHTML = `<div class="cdp-table-wrap"><table class="cdp-data"><thead>${head}</thead><tbody>${body}</tbody></table></div>
      <p class="cdp-dim cdp-note">Published count / contracted profiles per day.</p>`;
  }

  // ---- plumbing -----------------------------------------------------------
  function empty(el, msg) {
    el.innerHTML = `<p class="cdp-empty">${msg || "No data collected yet. The daily job fills this in after its first run."}</p>`;
  }

  function draw(el, opt) {
    if (!window.echarts) {
      el.innerHTML = '<p class="cdp-empty">Chart library failed to load.</p>';
      return null;
    }
    el.innerHTML = "";
    el.classList.add("cdp-canvas");
    const chart = echarts.init(el, null, { renderer: "svg" });
    chart.setOption(opt);
    charts.push(chart);
    return chart;
  }

  function renderAll() {
    charts.splice(0).forEach((c) => c.dispose());
    const t = theme();
    document.querySelectorAll(".cdp-chart").forEach((el) => {
      if (!data.days.length && el.dataset.kind !== "table") return empty(el);
      ({ summary: renderSummary, stacked: renderStacked, vendor: renderVendor, satellites: renderSatellites, table: renderTable })[el.dataset.kind](el, t);
    });
  }

  function init() {
    if (!document.querySelector(".cdp-chart")) return;
    fetch(DATA_URL, { cache: "no-cache" })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((json) => {
        data = json;
        renderAll();
        let timer;
        window.addEventListener("resize", () => {
          clearTimeout(timer);
          timer = setTimeout(() => charts.forEach((c) => c.resize()), 100);
        });
      })
      .catch((e) => {
        document.querySelectorAll(".cdp-chart").forEach((el) => empty(el, `Could not load data (${e}).`));
      });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

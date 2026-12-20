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

  // ---- shared chart options -----------------------------------------------
  function baseOption(t, days) {
    return {
      animation: false,
      textStyle: { color: t.text, fontFamily: "inherit" },
      grid: { left: 8, right: 40, top: 48, bottom: days.length > 120 ? 56 : 24, containLabel: true },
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
        data: days,
        axisLine: { lineStyle: { color: t.grid } },
        axisTick: { show: false },
        axisLabel: { color: t.text2, hideOverlap: true },
      },
      yAxis: {
        type: "value",
        name: "profiles / day",
        nameTextStyle: { color: t.text2, align: "left" },
        axisLabel: { color: t.text2, formatter: (v) => fmt(v) },
        splitLine: { lineStyle: { color: t.grid } },
      },
      dataZoom: days.length > 120 ? [{ type: "slider", bottom: 8, height: 20, start: Math.max(0, 100 - (90 / days.length) * 100), end: 100 }, { type: "inside" }] : [],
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
        <p class="cdp-tile-sub">7-day mean ${fmt(avg7)}</p>${state}
      </div>`;
    });
    const total = data.vendors.reduce((a, v) => a + (v.counts[i] || 0), 0);
    el.innerHTML = `<p class="cdp-meta">UTC day <strong>${day}</strong> · ${fmt(total)} profiles in total · file type <code>${data.product}</code> · updated ${data.generated_at.replace("T", " ").replace("Z", " UTC")}</p>
      <div class="cdp-tiles">${tiles.join("")}</div>`;
  }

  function renderStacked(el, t) {
    const { days, vendors } = sliceDays(+el.dataset.days);
    const act = activeVendors(vendors);
    const totalQuota = days.map((_, i) => {
      const qs = act.map((v) => v.quota[i]).filter((q) => q != null);
      return qs.length ? qs.reduce((a, b) => a + b, 0) : null;
    });
    const series = act.map((v) => ({
      name: v.short,
      type: "bar",
      stack: "ro",
      data: v.counts,
      barMaxWidth: 24,
      itemStyle: { color: t.series(v.id), borderColor: t.surface, borderWidth: 1 },
      emphasis: { focus: "series" },
    }));
    series.push(quotaSeries(t, "Contracted total", totalQuota));
    const opt = baseOption(t, days);
    opt.tooltip.formatter = (items) => {
      const i = items[0].dataIndex;
      const rows = act.map((v) => `<tr><td><span class="cdp-swatch" style="background:${t.series(v.id)}"></span>${v.short}</td><td class="num">${v.counts[i] == null ? statusLabel(v.status[i]) : fmt(v.counts[i])}</td></tr>`);
      const tot = act.reduce((a, v) => a + (v.counts[i] || 0), 0);
      rows.push(`<tr class="cdp-tt-total"><td>Total</td><td class="num">${fmt(tot)}</td></tr>`);
      if (totalQuota[i] != null) rows.push(`<tr><td>Contracted</td><td class="num">${fmt(totalQuota[i])}</td></tr>`);
      return `<strong>${days[i]}</strong><table class="cdp-tt">${rows.join("")}</table>`;
    };
    opt.series = series;
    return draw(el, opt);
  }

  function renderVendor(el, t) {
    const { days, vendors } = sliceDays(+el.dataset.days);
    const v = vendors.find((x) => x.id === el.dataset.vendor);
    if (!v) return (el.innerHTML = `<p class="cdp-empty">Unknown vendor “${el.dataset.vendor}”.</p>`);
    if (!v.counts.some((c) => c != null) && !v.quota.some((q) => q != null)) return empty(el, "No published data or contract for this vendor yet.");
    const avg = movingAverage(v.counts, 7);
    const opt = baseOption(t, days);
    opt.tooltip.formatter = (items) => {
      const i = items[0].dataIndex;
      const c = v.counts[i];
      const lines = [`<strong>${days[i]}</strong>`, `Published: ${c == null ? statusLabel(v.status[i]) : fmt(c)}`];
      if (avg[i] != null) lines.push(`7-day mean: ${fmt(avg[i])}`);
      if (v.quota[i] != null) lines.push(`Contracted: ${fmt(v.quota[i])}${c != null ? ` (${Math.round((100 * c) / v.quota[i])}%)` : ""}`);
      return lines.join("<br>");
    };
    opt.series = [
      { name: "Published", type: "bar", data: v.counts, barMaxWidth: 24, itemStyle: { color: t.series(v.id), borderRadius: [4, 4, 0, 0] } },
      { name: "7-day mean", type: "line", data: avg, symbol: "none", smooth: false, lineStyle: { color: t.avg, width: 2 }, itemStyle: { color: t.avg } },
      quotaSeries(t, "Contracted", v.quota),
    ];
    return draw(el, opt);
  }

  function renderTable(el) {
    const { days, vendors } = sliceDays(+el.dataset.days || 14);
    if (!days.length) return empty(el);
    let act = activeVendors(vendors);
    if (el.dataset.vendor) act = act.filter((v) => v.id === el.dataset.vendor);
    if (!act.length) return empty(el, "No published data or contract for this vendor yet.");
    const head = `<tr><th>UTC date</th>${act.map((v) => `<th class="num">${v.short}</th>`).join("")}${act.length > 1 ? '<th class="num">Total</th>' : ""}</tr>`;
    const body = days
      .map((d, i) => {
        const cells = act.map((v) => {
          const c = v.counts[i];
          const q = v.quota[i];
          if (c == null) return `<td class="num cdp-dim">${statusLabel(v.status[i])}</td>`;
          return `<td class="num">${fmt(c)}${q ? ` <span class="cdp-dim">/ ${fmt(q)}</span>` : ""}</td>`;
        });
        const tot = act.reduce((a, v) => a + (v.counts[i] || 0), 0);
        return `<tr><td>${d}</td>${cells.join("")}${act.length > 1 ? `<td class="num">${fmt(tot)}</td>` : ""}</tr>`;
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
    if (!window.echarts) return (el.innerHTML = '<p class="cdp-empty">Chart library failed to load.</p>');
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
      ({ summary: renderSummary, stacked: renderStacked, vendor: renderVendor, table: renderTable })[el.dataset.kind](el, t);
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

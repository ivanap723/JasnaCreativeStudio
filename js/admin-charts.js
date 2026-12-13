// Small charts for the admin pages, drawn with plain HTML and CSS (no library). Each function returns an HTML string.
// The bars are decorative: every value is also written as text, so the chart reads fine without seeing it.

// Horizontal bars, one per row: rows = [{ label, value }], format(value) -> the text shown at the end of the bar.
// tone: "" (pink), "green" or "amber".
function barChartHtml(rows, format = String, tone = "") {
  if (!rows.length) return '<p class="muted">Još nema podataka.</p>';
  const max = Math.max(...rows.map((row) => row.value), 1);
  return `<ul class="bar-chart${tone ? ` bar-chart-${tone}` : ""}">${rows.map((row) => `
    <li>
      <span class="bar-label">${escapeHtml(row.label)}</span>
      <span class="bar-track" aria-hidden="true"><span class="bar-fill" style="width:${Math.max((row.value / max) * 100, row.value > 0 ? 1.5 : 0)}%"></span></span>
      <span class="bar-value">${escapeHtml(format(row.value))}</span>
    </li>`).join("")}</ul>`;
}

// Vertical columns over time: columns = [{ label, value, parts?, selected?, key? }]. A column with a key can be clicked (data-key, see admin-analytics.js). compact: narrower columns for many of them
// (e.g. the days of a month); the value is written above a column only when it is not 0.
// parts = [{ value, tone, name }] draws one column in several colors (a stacked column): each part is as tall as its share of the value.
function columnChartHtml(columns, format = String, tone = "", compact = false) {
  if (!columns.length) return '<p class="muted">Još nema podataka.</p>';
  const max = Math.max(...columns.map((column) => column.value), 1);
  const fillHtml = (column) => {
    const height = `${Math.max((column.value / max) * 100, column.value > 0 ? 2 : 0)}%`;
    if (!column.parts) return `<span class="column-fill" style="height:${height}"></span>`;
    return `<span class="column-fill column-stack" style="height:${height}">${column.parts.filter((part) => part.value > 0).map((part) =>
      `<span class="column-part column-part-${part.tone || "pink"}" style="flex-grow:${part.value}" title="${escapeHtml(part.name)}: ${escapeHtml(format(part.value))}"></span>`).join("")}</span>`;
  };
  return `<div class="column-scroll"><ul class="column-chart${tone ? ` column-chart-${tone}` : ""}${compact ? " column-chart-compact" : ""}">${columns.map((column) => `
    <li class="${column.selected ? "column-selected" : ""}${column.key !== undefined ? " column-clickable" : ""}"${column.key !== undefined ? ` data-key="${escapeHtml(column.key)}" tabindex="0" role="button"` : ""} title="${escapeHtml(column.label)}: ${escapeHtml(format(column.value))}">
      <span class="column-value">${compact && column.value === 0 ? "" : escapeHtml(format(column.value))}</span>
      <span class="column-track" aria-hidden="true">${fillHtml(column)}</span>
      <span class="column-label">${escapeHtml(column.label)}</span>
    </li>`).join("")}</ul></div>`;
}

// A pie chart (plain CSS conic-gradient) with its legend: rows = [{ label, value, color? }]. Slice colors follow the chart tokens;
// every value and share is also written in the legend, so the pie is only a picture.
const PIE_COLORS = [
  "var(--color-accent)", "var(--color-chart-green)", "var(--color-chart-amber)", "var(--color-chart-blue)",
  "color-mix(in srgb, var(--color-accent) 50%, var(--color-chart-green))", "color-mix(in srgb, var(--color-chart-green) 50%, var(--color-chart-blue))",
  "color-mix(in srgb, var(--color-chart-blue) 50%, var(--color-chart-amber))", "color-mix(in srgb, var(--color-chart-amber) 50%, var(--color-accent))",
];
function pieChartHtml(rows, format = String) {
  const shown = rows.filter((row) => row.value > 0);
  const total = shown.reduce((n, row) => n + row.value, 0);
  if (!total) return '<p class="muted">Još nema podataka.</p>';
  let start = 0;
  const slices = shown.map((row, i) => {
    const share = (row.value / total) * 100;
    const slice = { ...row, color: row.color || PIE_COLORS[i % PIE_COLORS.length], from: start, to: start + share, share };
    start += share;
    return slice;
  });
  return `<div class="pie-chart">
    <div class="pie" role="img" aria-label="Kružni grafikon" style="background: conic-gradient(${slices.map((x) => `${x.color} ${x.from}% ${x.to}%`).join(", ")})"></div>
    <ul class="pie-legend">${slices.map((x) => `
      <li><i class="pie-swatch" style="background:${x.color}"></i><span class="pie-label">${escapeHtml(x.label)}</span> <strong>${escapeHtml(format(x.value))}</strong> <span class="muted">(${Math.round(x.share)}%)</span></li>`).join("")}
    </ul></div>`;
}

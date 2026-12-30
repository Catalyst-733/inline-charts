'use strict';

const { Plugin, addIcon, editorLivePreviewField, setIcon } = require('obsidian');
const { Prec, StateEffect, StateField } = require('@codemirror/state');
const { Decoration, EditorView, ViewPlugin, WidgetType } = require('@codemirror/view');
const { syntaxTree } = require('@codemirror/language');

/*
 * A chart is a piece of inline code, so notes stay readable without the plugin:
 *   `bar: 3 5 8`    `line: Jan 3, Feb 5, Mar 8`    `pie: Rent 35, Other 65`
 * Bars and lines start at 0, unless the text says otherwise:
 *   `line: Mon 71.4, Tue 70.6, min: 68, max: 75`    `line: Mon 71.4, Tue 70.6, min: auto`
 */

const KINDS = {
  bar: {
    title: 'Bar',
    longTitle: 'Bar chart',
    icon: '<path d="M3 13a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M15 9a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z"/><path d="M9 5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z"/>',
  },
  line: {
    title: 'Line',
    longTitle: 'Line chart',
    icon: '<path d="M4 19h16"/><path d="M4 15l4-6 4 2 4-5 4 4"/>',
  },
  pie: {
    title: 'Pie',
    longTitle: 'Pie chart',
    icon: '<path d="M10 3.2A9 9 0 1 0 20.8 14a1 1 0 0 0-1-1H13a2 2 0 0 1-2-2V4a.9.9 0 0 0-1-.8"/><path d="M15 3.5A9 9 0 0 1 20.5 9H16a1 1 0 0 1-1-1V3.5"/>',
  },
};
const iconId = (kind) => `inline-charts-${kind}`;

/* ---------- Text to chart and back ---------- */

const NUMBER = '-?(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
const ONLY_NUMBER = new RegExp(`^${NUMBER}$`);
const LABEL_AND_NUMBER = new RegExp(`^(?:(.*\\S)\\s+)?(${NUMBER})$`);

/** Why these rows can't be drawn, or '' when they can. */
function problemWith(kind, rows) {
  if (rows.length < 2) return 'Add at least two numbers.';
  if (kind !== 'pie') return '';
  if (rows.some((row) => row.value < 0)) return 'A pie chart can’t show numbers below 0.';
  return rows.some((row) => row.value > 0) ? '' : 'At least one number must be above 0.';
}

const IS_LIMIT = /^\s*(min|max):/i;

/** Where the axis starts or ends: a number, or undefined when there is no such setting or it makes no sense. The start can also be 'auto'. */
function readLimit(name, items) {
  const item = items.find((other) => IS_LIMIT.exec(other)?.[1].toLowerCase() === name);
  const text = item ? item.replace(IS_LIMIT, '').trim().toLowerCase() : '';
  return name === 'min' && text === 'auto' ? text : readNumber(text) ?? undefined;
}

/** Read a chart from text such as "bar: Jan 3, Feb 5". Returns null for any other text. */
function parseChart(text) {
  const match = /^\s*(bar|line|pie):\s*(.+?)\s*$/i.exec(text);
  if (!match) return null;
  const kind = match[1].toLowerCase();
  const items = match[2].split(',');
  const [min, max] = [readLimit('min', items), readLimit('max', items)];
  const values = items.filter((item) => !IS_LIMIT.test(item)).join(',').trim();
  let rows;
  if (values.includes(',')) {
    const parts = values.split(',').map((part) => LABEL_AND_NUMBER.exec(part.trim()));
    if (parts.some((part) => !part)) return null;
    rows = parts.map((part) => ({ label: part[1] || '', value: Number(part[2]) }));
  } else {
    const parts = values.split(/\s+/);
    if (parts.some((part) => !ONLY_NUMBER.test(part))) return null;
    rows = parts.map((part) => ({ label: '', value: Number(part) }));
  }
  return problemWith(kind, rows) ? null : { kind, rows, min, max };
}

/** Accept "1 200", "3,5" and "1,200" the way people type them. Returns null when it isn't a number. */
function readNumber(text) {
  let clean = text.replace(/\s/g, '').replace('−', '-');
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(clean)) clean = clean.replace(/,/g, '');
  else clean = clean.replace(',', '.');
  return ONLY_NUMBER.test(clean) ? Number(clean) : null;
}

/** Turn the typed rows into { text } or { problem }. Empty rows are skipped. */
function buildChart(kind, typed, min, max) {
  const rows = [];
  for (const row of typed) {
    const label = row.label.replace(/[`,\s]+/g, ' ').trim();
    if (!row.value.trim()) {
      if (label) return { problem: `“${label}” needs a number.` };
      continue;
    }
    const value = readNumber(row.value);
    if (value === null) return { problem: `“${row.value.trim()}” isn’t a number.` };
    rows.push({ label, value });
  }
  const problem = problemWith(kind, rows);
  if (problem) return { problem };
  const plain = (value) => (String(value).includes('e') ? value.toFixed(10).replace(/\.?0+$/, '') : String(value));
  const text = rows.some((row) => row.label)
    ? rows.map((row) => `${row.label} ${plain(row.value)}`.trim()).join(', ')
    : rows.map((row) => plain(row.value)).join(' ');
  const limit = (name, value) => (value === undefined ? '' : `, ${name}: ${value === 'auto' ? value : plain(value)}`);
  return { text: `${kind}: ${text}${limit('min', min)}${limit('max', max)}` };
}

/* ---------- Drawing ---------- */

const MOST_SLICES = 8;
const show = (value) => value.toLocaleString(undefined, { maximumFractionDigits: 10 });
const percent = (value, total) => `${Math.round((value / total) * 100)}%`;
const sumOf = (rows) => rows.reduce((sum, row) => sum + row.value, 0);

function describe({ kind, rows, min, max }) {
  const { low } = rangeOf(rows, min, max);
  const start = kind !== 'pie' && min !== undefined && low ? `, starting at ${show(low)}` : '';
  return `${KINDS[kind].longTitle}: ${rows.map((row) => `${row.label} ${show(row.value)}`.trim()).join(', ')}${start}`;
}

function addEl(parent, tag, cls, text) {
  const el = parent.ownerDocument.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
}

function addShape(parent, tag, attributes = {}) {
  const el = parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value);
  parent.append(el);
  return el;
}

const addSvg = (parent, width, height, attributes) =>
  addShape(parent, 'svg', { width, height, viewBox: `0 0 ${width} ${height}`, 'aria-hidden': 'true', ...attributes });

/**
 * Every chart starts from 0, so sizes can be compared honestly, unless `min` moves the start. `min` and `max` never cut off a value.
 * Auto goes from the lowest value to the highest. When they are all equal there is nothing to fit, so it starts from 0.
 */
function rangeOf(rows, min = 0, max) {
  const values = rows.map((row) => row.value);
  const fits = min === 'auto' && values.some((value) => value !== values[0]);
  const start = fits ? Infinity : min === 'auto' || !values.length ? 0 : min;
  const [low, high] = [Math.min(start, ...values), Math.max(max ?? (fits ? -Infinity : 0), ...values)];
  return { low, high: high === low ? low + 1 : high };
}

/** Bars and areas grow from 0, or from the end of the axis that is closest to it. */
const baseOf = ({ low, high }) => Math.min(high, Math.max(0, low));

/** Draw a chart. Small ones sit in a sentence, big ones are a block on a line of their own. */
function drawChart(doc, chart, big) {
  const box = doc.createElement('span');
  box.className = `inline-charts is-${chart.kind} ${big ? 'is-big' : 'is-small'}`;
  addEl(box, 'span', 'inline-charts-text', describe(chart));
  if (!big) drawChip(box, chart);
  else if (chart.kind === 'bar') drawBars(box, chart.rows, chart.min, chart.max);
  else if (chart.kind === 'pie') drawShares(box, chart.rows);
  else {
    drawPlot(box, chart.rows, chart.min, chart.max);
    drawSummary(box, chart.rows);
  }
  return box;
}

/** A tiny drawing and one number: the last one, or the first share of a pie. */
function drawChip(box, { kind, rows, min, max }) {
  const range = rangeOf(rows, min, max);
  const { low, high } = range;
  const base = baseOf(range);
  const y = (value) => 1 + ((high - value) / (high - low)) * 12;
  const last = rows[rows.length - 1];
  if (kind === 'bar') {
    const svg = addSvg(box, rows.length * 7 - 2, 14);
    rows.forEach((row, i) => {
      const top = Math.min(y(row.value), y(base) - (row.value < 0 ? 0 : 1.5));
      const height = Math.max(Math.abs(y(row.value) - y(base)), 1.5);
      addShape(svg, 'rect', { x: i * 7, y: top, width: 5, height, rx: 1, class: `inline-charts-fill${row === last ? '' : ' is-quiet'}` });
    });
  } else if (kind === 'line') {
    const svg = addSvg(box, (rows.length - 1) * 8 + 4, 14);
    // Same scale as the bars, moved to the middle so a flat line doesn't stick to the top.
    const heights = rows.map((row) => y(row.value));
    const shift = 7 - (Math.min(...heights) + Math.max(...heights)) / 2;
    addShape(svg, 'path', { d: `M${heights.map((height, i) => `${2 + i * 8} ${height + shift}`).join('L')}`, class: 'inline-charts-line' });
  } else {
    const svg = addSvg(box, 36, 14);
    const first = Math.min(34, Math.max(2, (rows[0].value / sumOf(rows)) * 34));
    addShape(svg, 'rect', { x: 0, y: 3, width: first, height: 8, rx: 2, class: 'inline-charts-fill' });
    if (first < 34) addShape(svg, 'rect', { x: first + 2, y: 3, width: 34 - first, height: 8, rx: 2, class: 'inline-charts-fill is-quiet' });
  }
  addEl(box, 'span', 'inline-charts-number', kind === 'pie' ? percent(rows[0].value, sumOf(rows)) : show(last.value)).ariaHidden = 'true';
}

/** The part of the track that a value covers, in percent. Numbers below 0 go left from the 0 line. */
function setTrack(fill, value, range) {
  const { low, high } = range;
  const base = baseOf(range);
  const at = (number) => ((number - low) / (high - low)) * 100;
  fill.style.left = `${Math.min(at(base), at(value))}%`;
  fill.style.width = `${Math.abs(at(value) - at(base))}%`;
}

function addTrack(parent) {
  return addEl(addEl(parent, 'span', 'inline-charts-track'), 'span', 'inline-charts-track-fill');
}

function drawBars(box, rows, min, max) {
  const range = rangeOf(rows, min, max);
  const top = Math.max(...rows.map((row) => row.value));
  const table = addEl(box, 'span', `inline-charts-table${rows.some((row) => row.label) ? '' : ' is-unnamed'}`);
  for (const row of rows) {
    const line = addEl(table, 'span', `inline-charts-table-row${row.value === top ? ' is-top' : ''}`);
    addEl(line, 'span', 'inline-charts-name', row.label);
    setTrack(addTrack(line), row.value, range);
    addEl(line, 'span', 'inline-charts-value', show(row.value));
  }
}

/** The line itself. It stretches to the width of the note, so everything is placed in percent. */
function drawPlot(box, rows, min, max) {
  const range = rangeOf(rows, min, max);
  const { low, high } = range;
  const base = baseOf(range);
  const step = 100 / (rows.length - 1);
  const y = (value) => ((high - value) / (high - low)) * 100;
  const top = rows.findIndex((row) => row.value === Math.max(...rows.map((other) => other.value)));
  const plot = addEl(box, 'span', 'inline-charts-plot');
  const svg = addSvg(plot, 100, 100, { preserveAspectRatio: 'none' });
  const path = `M${rows.map((row, i) => `${i * step} ${y(row.value)}`).join('L')}`;
  addShape(svg, 'path', { d: `${path}L100 ${y(base)}L0 ${y(base)}Z`, class: 'inline-charts-area' });
  addShape(svg, 'path', { d: `M0 ${y(base)}H100`, class: 'inline-charts-axis' });
  addShape(svg, 'path', { d: path, class: 'inline-charts-line' });

  const every = Math.ceil(rows.length / 8);
  const names = rows.some((row) => row.label) ? addEl(box, 'span', 'inline-charts-names') : null;
  rows.forEach((row, i) => {
    const named = i % every === 0;
    const point = addEl(plot, 'span', `inline-charts-point${i === top ? ' is-top' : ''}`);
    point.style.left = `${i * step}%`;
    point.style.width = `${step}%`;
    addEl(point, 'span', 'inline-charts-dot').style.top = `${y(row.value)}%`;
    addEl(point, 'span', 'inline-charts-point-value', named ? show(row.value) : `${row.label} ${show(row.value)}`.trim()).style.top = `${y(row.value)}%`;
    if (!names || !named) return;
    const name = addEl(names, 'span', `inline-charts-name${i === rows.length - 1 ? ' is-last' : ''}`, row.label);
    name.style.left = `${i * step}%`;
    name.style.maxWidth = `${step * every * 0.64}%`;
  });
}

function drawSummary(box, rows) {
  const values = rows.map((row) => row.value);
  const summary = addEl(box, 'span', 'inline-charts-summary');
  for (const [name, value] of [['Lowest', Math.min(...values)], ['Highest', Math.max(...values)], ['Latest', values[values.length - 1]]]) {
    const item = addEl(summary, 'span', name === 'Highest' ? 'is-top' : '');
    addEl(item, 'span', 'inline-charts-name', name);
    addEl(item, 'span', 'inline-charts-value', show(value));
  }
}

/** Past eight slices the rest are added up as "Other". The bigger the slice, the stronger its shade. */
function slicesOf(rows) {
  const slices = rows.map(({ label, value }) => ({ label, value }));
  if (slices.length > MOST_SLICES) slices.push({ label: 'Other', value: sumOf(slices.splice(MOST_SLICES - 1)) });
  const ranked = [...slices].sort((a, b) => b.value - a.value);
  for (const slice of slices) slice.shade = 1 - (0.72 * ranked.indexOf(slice)) / Math.max(3, slices.length - 1);
  return slices;
}

function drawSplit(box, slices) {
  const split = addEl(box, 'span', 'inline-charts-split');
  for (const slice of slices) {
    if (!slice.value) continue;
    const part = addEl(split, 'span', 'inline-charts-part');
    part.style.flexGrow = slice.value;
    part.style.opacity = slice.shade;
  }
}

function drawShares(box, rows) {
  const slices = slicesOf(rows);
  const total = sumOf(slices);
  const top = Math.max(...slices.map((slice) => slice.value));
  const isPercent = Math.abs(total - 100) < 0.01;
  drawSplit(box, slices);
  const table = addEl(box, 'span', 'inline-charts-table');
  for (const slice of slices) {
    const line = addEl(table, 'span', `inline-charts-table-row${slice.value === top ? ' is-top' : ''}`);
    addEl(line, 'span', 'inline-charts-part').style.opacity = slice.shade;
    addEl(line, 'span', 'inline-charts-name', slice.label || show(slice.value));
    addEl(line, 'span', 'inline-charts-amount', slice.label && !isPercent ? show(slice.value) : '');
    addEl(line, 'span', 'inline-charts-value', percent(slice.value, total));
  }
}

/* ---------- The big version that opens when you point at a small chart ---------- */

let closeCard = () => {};

function addCard(box, chart) {
  let timer;
  box.addEventListener('mouseenter', () => {
    const win = box.ownerDocument.defaultView;
    win.clearTimeout(timer);
    timer = win.setTimeout(() => openCard(box, chart), 150);
  });
  box.addEventListener('mouseleave', () => {
    box.ownerDocument.defaultView.clearTimeout(timer);
    closeCard();
  });
}

function openCard(box, chart) {
  closeCard();
  if (!box.isConnected) return;
  const doc = box.ownerDocument;
  const card = addEl(doc.body, 'div', 'inline-charts-card');
  card.append(drawChart(doc, chart, true));
  const place = box.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = card;
  const view = doc.documentElement;
  const left = Math.max(8, Math.min(place.left + place.width / 2 - width / 2, view.clientWidth - width - 8));
  const fitsAbove = place.top - height - 10 >= 8;
  card.style.left = `${left}px`;
  card.style.top = `${fitsAbove ? place.top - height - 10 : place.bottom + 10}px`;
  // The chart can be redrawn or scrolled away without the mouse ever leaving it.
  const check = (event) => {
    if (event.type !== 'mousemove' || !box.isConnected || !box.contains(event.target)) closeCard();
  };
  const events = ['mousemove', 'mousedown', 'keydown', 'wheel'];
  for (const name of events) doc.addEventListener(name, check, { capture: true, passive: true });
  closeCard = () => {
    for (const name of events) doc.removeEventListener(name, check, { capture: true });
    card.remove();
    closeCard = () => {};
  };
}

/** Draw a chart for a note, with the card for small ones. */
function drawNoteChart(doc, chart, big) {
  const box = drawChart(doc, chart, big);
  if (!big) addCard(box, chart);
  return box;
}

/* ---------- Reading view ---------- */

/** Is this code the only thing on its line of the paragraph? */
function isAlone(code) {
  if (code.parentElement?.tagName !== 'P') return false;
  for (const side of ['previousSibling', 'nextSibling']) {
    for (let node = code[side]; node && node.nodeName !== 'BR'; node = node[side]) {
      if (node.nodeType !== 3 || node.textContent.trim()) return false;
    }
  }
  return true;
}

function renderCharts(el) {
  const found = [...el.querySelectorAll('code')]
    .filter((code) => !code.closest('pre'))
    .map((code) => ({ code, chart: parseChart(code.textContent), big: isAlone(code) }));
  for (const { code, chart, big } of found) if (chart) code.replaceWith(drawNoteChart(el.ownerDocument, chart, big));
}

/* ---------- Editing view (live preview) ---------- */

class ChartWidget extends WidgetType {
  constructor(text, big) {
    super();
    this.text = text;
    this.big = big;
  }

  eq(other) {
    return other.text === this.text && other.big === this.big;
  }

  toDOM(view) {
    const box = drawNoteChart(view.dom.ownerDocument, parseChart(this.text), this.big);
    box.classList.add('is-editable');
    // Not 'click': the note can redraw the chart between pressing and releasing, and then no click arrives.
    box.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const old = `\`${this.text}\``;
      // Obsidian hides the first backtick itself, which can put the reported position just after it.
      const at = view.posAtDOM(box);
      const from = view.state.sliceDoc(at, at + old.length) === old ? at : at - 1;
      closeCard();
      openEditor(view, from, from + old.length, parseChart(this.text));
    });
    return box;
  }

  destroy() {
    closeCard();
  }

  ignoreEvent(event) {
    return event.type === 'mousedown' && event.button === 0;
  }
}

function livePreview() {
  const build = (view) => {
    if (!view.state.field(editorLivePreviewField, false)) return Decoration.none;
    const { doc, selection } = view.state;
    const open = view.state.field(openChart, false);
    const charts = [];
    for (const range of view.visibleRanges) {
      syntaxTree(view.state).iterate({
        from: range.from,
        to: range.to,
        enter: (node) => {
          if (!node.name.includes('inline-code') || node.name.includes('formatting')) return;
          const from = node.from - 1;
          const to = node.to + 1;
          const text = doc.sliceString(node.from, node.to);
          if (from < 0 || doc.sliceString(from, to) !== `\`${text}\`` || !parseChart(text)) return;
          if (open && open.from === from && open.to === to) return;
          // Show the text while the cursor is inside it or a selection covers it.
          if (selection.ranges.some((part) => part.from < to && part.to > from)) return;
          const big = doc.lineAt(from).text.trim() === `\`${text}\``;
          charts.push(Decoration.replace({ widget: new ChartWidget(text, big) }).range(from, to));
        },
      });
    }
    return Decoration.set(charts, true);
  };
  return ViewPlugin.fromClass(
    class {
      constructor(view) {
        this.decorations = build(view);
      }
      update(update) {
        const differs = (field) => update.startState.field(field, false) !== update.state.field(field, false);
        const changed =
          update.docChanged || update.viewportChanged || update.selectionSet ||
          syntaxTree(update.startState) !== syntaxTree(update.state) || differs(editorLivePreviewField) || differs(openChart);
        if (changed) this.decorations = build(update.view);
      }
    },
    { decorations: (value) => value.decorations }
  );
}

/* ---------- Editing a chart right in the note ---------- */

/** Shows an element that already exists, so nothing typed in it is lost when the note is redrawn. */
class HostWidget extends WidgetType {
  constructor(el) {
    super();
    this.el = el;
  }

  eq(other) {
    return other.el === this.el;
  }

  toDOM() {
    return this.el;
  }

  ignoreEvent() {
    return true;
  }
}

const isAloneAt = (state, from, to) => {
  const line = state.doc.lineAt(from);
  return !(state.sliceDoc(line.from, from) + state.sliceDoc(to, line.to)).trim();
};

const setOpenChart = StateEffect.define();

/** The chart being edited: { editor, from, to }, or null. A new chart has from === to until it is saved. */
const openChart = StateField.define({
  create: () => null,
  update(open, transaction) {
    for (const effect of transaction.effects) if (effect.is(setOpenChart)) return effect.value;
    if (!open || !transaction.docChanged) return open;
    const { editor } = open;
    if (!editor.old) {
      const at = transaction.changes.mapPos(open.from, -1);
      return { editor, from: at, to: at };
    }
    const from = transaction.changes.mapPos(open.from, 1);
    const to = transaction.changes.mapPos(open.to, -1);
    // Something else changed or removed the chart, for example a sync.
    return transaction.state.doc.sliceString(from, Math.max(from, to)) === editor.old ? { editor, from, to } : null;
  },
  provide: (field) =>
    EditorView.decorations.compute([field], (state) => {
      const open = state.field(field);
      if (!open) return Decoration.none;
      const { editor, from, to } = open;
      const alone = isAloneAt(state, from, to);
      const widget = new HostWidget(alone ? editor.el : editor.previewEl);
      const parts = [from === to ? Decoration.widget({ widget, side: 1 }).range(from) : Decoration.replace({ widget }).range(from, to)];
      // In a sentence the chart stays in its place and the rows open under the paragraph.
      if (!alone) parts.push(Decoration.widget({ widget: new HostWidget(editor.el), block: true, side: 2 }).range(state.doc.lineAt(from).to));
      return Decoration.set(parts, true);
    }),
});

function openEditor(view, from, to, chart) {
  const open = view.state.field(openChart, false);
  if (open === undefined) return;
  if (open) {
    const changes = open.editor.finish();
    if (!changes) return;
    [from, to] = [changes.mapPos(from, 1), changes.mapPos(to, 1)];
  }
  const editor = new ChartEditor(view, chart, from, to);
  view.dispatch({ effects: setOpenChart.of({ editor, from, to }) });
  // The menu gives the focus back to the note when it closes, so wait for that.
  view.dom.ownerDocument.defaultView.setTimeout(() => editor.focus(0), 0);
}

const SAMPLES = { bar: 'bar: 4 6 5 8 9', line: 'line: 3 5 4 7 6 9', pie: 'pie: 45 30 25' };

class ChartEditor {
  constructor(view, chart, from, to) {
    const old = view.state.sliceDoc(from, to);
    const alone = isAloneAt(view.state, from, to);
    Object.assign(this, { view, kind: chart.kind, auto: chart.min === 'auto', at: from, old });
    this.limits = { min: this.auto ? '' : String(chart.min ?? ''), max: String(chart.max ?? '') };
    this.typed = chart.rows.map((row) => ({ label: row.label, value: String(row.value) }));
    while (this.typed.length < 3 && !old) this.typed.push({ label: '', value: '' });

    const doc = view.dom.ownerDocument;
    this.previewEl = doc.createElement('span');
    // The space around the block is padding, because the note can't measure margins.
    this.el = doc.createElement('div');
    this.el.className = `inline-charts-place${alone ? ' is-alone' : ''}`;
    this.el.contentEditable = 'false';
    this.el.addEventListener('keydown', (event) => this.onKey(event));
    this.blockEl = addEl(this.el, 'div', 'inline-charts-editor');
    this.drawingEl = addEl(this.blockEl, 'div', 'inline-charts-drawing');
    this.rowsEl = addEl(this.blockEl, 'div', 'inline-charts-rows');
    const footer = addEl(this.blockEl, 'div', 'inline-charts-footer');
    this.addButtonTo(footer, 'inline-charts-add', 'plus', 'Add row', () => this.addRow());
    this.problemEl = addEl(footer, 'div', 'inline-charts-problem');
    this.problemEl.ariaLive = 'polite';
    this.addLimits(footer);
    const kinds = addEl(footer, 'div', 'inline-charts-kinds');
    this.kindButtons = Object.entries(KINDS).map(([kind, { title }]) => {
      const button = this.addButtonTo(kinds, 'clickable-icon', iconId(kind), null, () => {
        this.kind = kind;
        this.drawRows();
        this.focus(0);
      });
      button.ariaLabel = title;
      return { kind, button };
    });
    this.addButtonTo(footer, 'mod-cta', null, 'Done', () => this.finish());
    this.drawRows();
  }

  /** A small box to choose where the axis starts and ends. Auto and empty fields show what the chart uses by itself. */
  addLimits(footer) {
    const box = addEl(footer, 'div', 'inline-charts-limits');
    this.autoButton = this.addButtonTo(box, 'inline-charts-auto', null, 'Auto', () => {
      this.auto = !this.auto;
      for (const name of ['min', 'max']) this.limitEls[name].value = this.limits[name] = '';
      this.refresh();
    });
    this.autoButton.ariaLabel = 'Fit the axis to the numbers';
    this.limitEls = {};
    for (const [name, title] of [['min', 'Min'], ['max', 'Max']]) {
      const input = addEl(addEl(box, 'label', '', title), 'input');
      Object.assign(input, { type: 'text', inputMode: 'decimal', value: this.limits[name] });
      input.addEventListener('input', () => {
        this.limits[name] = input.value;
        if (name === 'min') this.auto = false;
        this.refresh();
      });
      this.limitEls[name] = input;
    }
  }

  /** The limits to use. A field that is empty or isn't a number counts as not set. */
  readLimits() {
    const [min, max] = ['min', 'max'].map((name) => readNumber(this.limits[name]) ?? undefined);
    return [this.auto ? 'auto' : min, max];
  }

  addButtonTo(parent, cls, icon, text, onClick) {
    const button = addEl(parent, 'button', cls);
    button.type = 'button';
    if (icon) setIcon(text === null ? button : addEl(button, 'span'), icon);
    if (text !== null) addEl(button, 'span', '', text);
    button.addEventListener('click', onClick);
    return button;
  }

  /** Rows: a handle to drag, the name, the number, and what it looks like. */
  drawRows() {
    for (const { kind, button } of this.kindButtons) button.ariaPressed = String(kind === this.kind);
    this.blockEl.dataset.kind = this.kind;
    this.rowsEl.replaceChildren();
    this.parts = new Map();
    for (const row of this.typed) {
      const el = addEl(this.rowsEl, 'div', 'inline-charts-row');
      const grip = addEl(el, 'span', 'inline-charts-grip');
      setIcon(grip, 'grip-vertical');
      grip.addEventListener('pointerdown', (event) => this.drag(event, row));
      const part = { el, label: this.addInput(el, row, 'label', 'Name'), value: this.addInput(el, row, 'value', 'Number') };
      part.value.inputMode = 'decimal';
      if (this.kind === 'bar') part.fill = addTrack(el);
      if (this.kind === 'pie') part.share = addEl(el, 'span', 'inline-charts-value');
      const remove = this.addButtonTo(el, 'clickable-icon inline-charts-remove', 'x', null, () => this.removeRow(row));
      remove.ariaLabel = 'Remove';
      remove.tabIndex = -1;
      this.parts.set(row, part);
    }
    this.refresh();
  }

  addInput(parent, row, key, placeholder) {
    const input = addEl(parent, 'input', `inline-charts-${key}-input`);
    Object.assign(input, { type: 'text', value: row[key], placeholder, ariaLabel: placeholder });
    input.addEventListener('input', () => {
      row[key] = input.value;
      this.refresh();
    });
    return input;
  }

  /** Redraw everything except the inputs. Rows that are still being typed are left out, so nothing goes blank halfway. */
  refresh() {
    const { kind, typed, parts } = this;
    const limits = this.readLimits();
    const doc = this.el.ownerDocument;
    this.problemEl.textContent = '';
    const ready = typed.filter((row) => readNumber(row.value) !== null);
    const { text } = buildChart(kind, ready, ...limits);
    const chart = parseChart(text || SAMPLES[kind]);

    const [before, after] = this.spaces();
    this.previewEl.replaceChildren(before, drawChart(doc, chart, false), after);
    this.previewEl.className = `inline-charts-preview${text ? '' : ' is-sample'}`;
    this.drawingEl.replaceChildren();
    this.drawingEl.classList.toggle('is-sample', !text);
    if (kind === 'line') drawPlot(this.drawingEl, chart.rows, chart.min, chart.max);
    if (kind === 'pie') drawSplit(this.drawingEl, slicesOf(chart.rows));

    const numbers = ready.map((row) => ({ value: readNumber(row.value) }));
    const range = rangeOf(numbers, ...limits);
    const top = Math.max(...numbers.map((row) => row.value));
    const total = kind === 'pie' && text ? sumOf(numbers) : 0;
    typed.forEach((row) => {
      const { el, fill, share } = parts.get(row);
      const value = readNumber(row.value);
      el.classList.toggle('is-top', value !== null && value === top);
      if (fill) {
        fill.hidden = value === null;
        setTrack(fill, value ?? 0, range);
      }
      if (share) share.textContent = total && value !== null ? percent(value, total) : '';
    });
    this.autoButton.ariaPressed = String(this.auto);
    this.limitEls.min.placeholder = numbers.length ? show(range.low) : '';
    this.limitEls.max.placeholder = numbers.length ? show(range.high) : '';
  }

  onKey(event) {
    const row = this.typed.find((item) => this.parts.get(item).el.contains(event.target));
    if (event.isComposing) return;
    const done = () => event.preventDefault();
    if (event.key === 'Escape') {
      done();
      this.close();
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      done();
      this.finish();
    } else if (event.key === 'Enter' && Object.values(this.limitEls).includes(event.target)) {
      done();
      this.finish();
    } else if (row && event.target.tagName === 'INPUT') {
      const index = this.typed.indexOf(row);
      const key = event.target === this.parts.get(row).value ? 'value' : 'label';
      const isEmpty = !row.label.trim() && !row.value.trim();
      if (event.key === 'Enter') {
        done();
        if (index < this.typed.length - 1) this.focus(index + 1, key);
        else if (isEmpty && index > 0) this.finish();
        else this.addRow(key);
      } else if (event.key === 'Backspace' && isEmpty && this.typed.length > 1) {
        done();
        this.removeRow(row, Math.max(0, index - 1), key);
      } else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
        done();
        this.moveRow(row, index + (event.key === 'ArrowUp' ? -1 : 1));
        this.focus(this.typed.indexOf(row), key);
      }
    }
  }

  focus(index, key = 'label') {
    const part = this.parts.get(this.typed[index]);
    part[key].focus({ preventScroll: true });
    part.el.scrollIntoView({ block: 'nearest' });
  }

  addRow(key) {
    this.typed.push({ label: '', value: '' });
    this.drawRows();
    this.focus(this.typed.length - 1, key);
  }

  removeRow(row, next = this.typed.indexOf(row), key) {
    this.typed.splice(this.typed.indexOf(row), 1);
    if (!this.typed.length) this.typed.push({ label: '', value: '' });
    this.drawRows();
    this.focus(Math.min(next, this.typed.length - 1), key);
  }

  moveRow(row, to) {
    const from = this.typed.indexOf(row);
    if (to === from || to < 0 || to >= this.typed.length) return;
    this.typed.splice(to, 0, ...this.typed.splice(from, 1));
    this.rowsEl.insertBefore(this.parts.get(row).el, this.rowsEl.children[to > from ? to + 1 : to] || null);
    this.refresh();
  }

  drag(event, row) {
    if (event.button) return;
    event.preventDefault();
    const doc = this.el.ownerDocument;
    const { el } = this.parts.get(row);
    el.classList.add('is-dragged');
    const move = ({ clientY }) => {
      const under = [...this.rowsEl.children].findIndex((other) => clientY < other.getBoundingClientRect().bottom);
      this.moveRow(row, under < 0 ? this.typed.length - 1 : under);
    };
    const stop = () => {
      el.classList.remove('is-dragged');
      doc.removeEventListener('pointermove', move);
      for (const name of ['pointerup', 'pointercancel']) doc.removeEventListener(name, stop);
    };
    doc.addEventListener('pointermove', move);
    for (const name of ['pointerup', 'pointercancel']) doc.addEventListener(name, stop);
  }

  /** Keep a space between a new chart and the words next to it. */
  spaces() {
    const { state } = this.view;
    const at = state.field(openChart)?.from ?? this.at;
    if (this.old) return ['', ''];
    const line = state.doc.lineAt(at);
    return [/\S$/.test(state.sliceDoc(line.from, at)) ? ' ' : '', /^[\p{L}\p{N}]/u.test(state.sliceDoc(at, line.to)) ? ' ' : ''];
  }

  /** Save and close. Returns the change made to the note, or null when something still has to be fixed. */
  finish() {
    if (!this.old && this.typed.every((row) => !row.label.trim() && !row.value.trim())) return this.close();
    const wrong = this.kind !== 'pie' && Object.values(this.limits).find((limit) => limit.trim() && readNumber(limit) === null);
    const { text, problem } = wrong ? { problem: `“${wrong.trim()}” isn’t a number.` } : buildChart(this.kind, this.typed, ...this.readLimits());
    if (problem) {
      this.problemEl.textContent = problem;
      return null;
    }
    const { from, to } = this.view.state.field(openChart);
    const [before, after] = this.spaces();
    const insert = `${before}\`${text}\`${after}`;
    return this.close({ changes: { from, to, insert }, selection: { anchor: from + insert.length } });
  }

  close(change = {}) {
    const transaction = this.view.state.update({ ...change, effects: setOpenChart.of(null) });
    this.view.dispatch(transaction);
    this.view.focus();
    return transaction.changes;
  }
}

/* ---------- Plugin ---------- */

class InlineChartsPlugin extends Plugin {
  onload() {
    for (const [kind, { longTitle, icon }] of Object.entries(KINDS)) {
      addIcon(iconId(kind), `<g transform="scale(4.1667)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icon}</g>`);
      this.addCommand({
        id: `insert-${kind}`,
        name: `Insert ${longTitle.toLowerCase()}`,
        icon: iconId(kind),
        editorCallback: (editor) => this.insert(editor, kind),
      });
    }
    this.registerEvent(
      this.app.workspace.on('editor-menu', (menu, editor) => {
        for (const [kind, { title }] of Object.entries(KINDS)) {
          // Sections that start with "selection.insert" land in Obsidian's own Insert submenu.
          menu.addItem((item) =>
            item.setSection('selection.insert.charts').setTitle(title).setIcon(iconId(kind)).onClick(() => this.insert(editor, kind))
          );
        }
      })
    );
    this.register(() => closeCard());
    this.registerMarkdownPostProcessor((el) => renderCharts(el));
    // Obsidian also hides the backticks. Without top priority its rule can win and leave the chart blank.
    this.registerEditorExtension(Prec.highest([openChart, livePreview()]));
  }

  insert(editor, kind) {
    const at = editor.posToOffset(editor.getCursor('to'));
    openEditor(editor.cm, at, at, { kind, rows: [] });
  }
}

module.exports = InlineChartsPlugin;
module.exports.logic = { buildChart, drawChart, parseChart, rangeOf, readNumber, slicesOf };

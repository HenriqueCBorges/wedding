<script setup>
// Pagamentos por mês: barras empilhadas (pago embaixo, a pagar em cima), com dica ao passar o mouse.
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { brl, brlShort, monthLabel, WEDDING_DAY, today } from './budget.js';

const props = defineProps({ series: Array });
const COLORS = { pago: '#b8893a', aPagar: '#6a84d0' }; // validados no fundo escuro do painel

const box = ref(null);
const width = ref(640);
let ro;
onMounted(() => {
  ro = new ResizeObserver(([e]) => (width.value = Math.max(280, Math.round(e.contentRect.width))));
  ro.observe(box.value);
});
onUnmounted(() => ro?.disconnect());

const H = 230;
const PAD = { top: 14, right: 8, bottom: 30, left: 62 };
const plotW = computed(() => width.value - PAD.left - PAD.right);
const plotH = H - PAD.top - PAD.bottom;

// escala "redonda" para o eixo
const maxV = computed(() => Math.max(1, ...props.series.map((m) => m.pago + m.aPagar)));
const ticks = computed(() => {
  const raw = maxV.value / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw);
  const out = [];
  for (let v = 0; v <= maxV.value + step * 0.001; v += step) out.push(v);
  if (out[out.length - 1] < maxV.value) out.push(out[out.length - 1] + step);
  return out;
});
const top = computed(() => ticks.value[ticks.value.length - 1]);
const y = (v) => PAD.top + plotH - (v / top.value) * plotH;

const slot = computed(() => plotW.value / Math.max(1, props.series.length));
const barW = computed(() => Math.max(6, Math.min(34, slot.value * 0.56)));
const x = (i) => PAD.left + slot.value * i + (slot.value - barW.value) / 2;
// rótulos do eixo x sem encavalar
const every = computed(() => Math.max(1, Math.ceil(46 / slot.value)));

// segmento com cantos de cima arredondados (4px) quando é o topo da pilha
function seg(i, from, to, rounded) {
  const x0 = x(i);
  const w = barW.value;
  const y0 = y(to);
  const y1 = y(from);
  const h = Math.max(0, y1 - y0);
  if (h <= 0) return '';
  const r = rounded ? Math.min(4, h, w / 2) : 0;
  return `M${x0},${y1} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + w - r} Q${x0 + w},${y0} ${x0 + w},${y0 + r} V${y1} Z`;
}
const GAP = 2; // espaço entre os segmentos empilhados
const bars = computed(() =>
  props.series.map((m, i) => {
    const total = m.pago + m.aPagar;
    const gapV = m.pago && m.aPagar ? (GAP / plotH) * top.value : 0;
    return {
      ...m,
      i,
      pagoPath: seg(i, 0, m.pago, !m.aPagar),
      aPagarPath: m.aPagar ? seg(i, m.pago + gapV, total + gapV, true) : '',
    };
  }),
);
const weddingIdx = computed(() => props.series.findIndex((m) => m.key === WEDDING_DAY.slice(0, 7)));
const todayIdx = computed(() => props.series.findIndex((m) => m.key === today().slice(0, 7)));

const hover = ref(-1);
const tip = computed(() => {
  const m = props.series[hover.value];
  if (!m) return null;
  const left = Math.min(Math.max(x(hover.value) + barW.value / 2, 90), width.value - 90);
  return { m, left };
});
const showTable = ref(false);
</script>

<template>
  <div class="bc">
    <div class="bc-head">
      <ul class="bc-legend">
        <li><i :style="{ background: COLORS.pago }"></i> Pago</li>
        <li><i :style="{ background: COLORS.aPagar }"></i> A pagar</li>
      </ul>
      <button class="b bc-toggle" type="button" :aria-pressed="showTable" @click="showTable = !showTable">
        {{ showTable ? 'Ver gráfico' : 'Ver tabela' }}
      </button>
    </div>

    <div v-show="!showTable" ref="box" class="bc-box" @mouseleave="hover = -1">
      <svg :width="width" :height="H" role="img" aria-label="Pagamentos por mês: pago e a pagar">
        <g class="bc-grid">
          <g v-for="t in ticks" :key="t">
            <line :x1="PAD.left" :x2="width - PAD.right" :y1="y(t)" :y2="y(t)" />
            <text :x="PAD.left - 8" :y="y(t) + 4" text-anchor="end">{{ brlShort(t) }}</text>
          </g>
        </g>
        <!-- mês do casamento e mês atual -->
        <g v-if="weddingIdx >= 0" class="bc-mark wedding">
          <line :x1="x(weddingIdx) + barW / 2" :x2="x(weddingIdx) + barW / 2" :y1="PAD.top" :y2="PAD.top + plotH" />
          <text :x="x(weddingIdx) + barW / 2" :y="PAD.top - 2" text-anchor="middle">♡ casamento</text>
        </g>
        <g v-for="b in bars" :key="b.key">
          <path v-if="b.pagoPath" :d="b.pagoPath" :fill="COLORS.pago" :class="{ dim: hover >= 0 && hover !== b.i }" />
          <path v-if="b.aPagarPath" :d="b.aPagarPath" :fill="COLORS.aPagar" :class="{ dim: hover >= 0 && hover !== b.i }" />
          <text
            v-if="b.i % every === 0 || b.i === todayIdx"
            :x="x(b.i) + barW / 2"
            :y="H - 10"
            text-anchor="middle"
            :class="['bc-x', { now: b.i === todayIdx }]"
          >
            {{ b.i === todayIdx ? 'hoje' : monthLabel(b.key) }}
          </text>
          <!-- área de toque maior que a barra -->
          <rect
            class="bc-hit"
            :x="PAD.left + slot * b.i"
            :y="PAD.top"
            :width="slot"
            :height="plotH"
            @mouseenter="hover = b.i"
            @click="hover = b.i"
          />
        </g>
        <line class="bc-base" :x1="PAD.left" :x2="width - PAD.right" :y1="PAD.top + plotH" :y2="PAD.top + plotH" />
      </svg>
      <div v-if="tip" class="bc-tip" :style="{ left: tip.left + 'px' }">
        <strong>{{ monthLabel(tip.m.key) }}</strong>
        <span><i :style="{ background: COLORS.pago }"></i> Pago <b>{{ brl(tip.m.pago) }}</b></span>
        <span><i :style="{ background: COLORS.aPagar }"></i> A pagar <b>{{ brl(tip.m.aPagar) }}</b></span>
        <small v-if="tip.m.atrasado">⚠ {{ brl(tip.m.atrasado) }} em atraso</small>
      </div>
    </div>

    <table v-if="showTable" class="bc-table">
      <thead>
        <tr><th>Mês</th><th>Pago</th><th>A pagar</th></tr>
      </thead>
      <tbody>
        <tr v-for="m in series" :key="m.key">
          <td>{{ monthLabel(m.key) }}</td>
          <td>{{ brl(m.pago) }}</td>
          <td>{{ brl(m.aPagar) }}<small v-if="m.atrasado"> ({{ brl(m.atrasado) }} em atraso)</small></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.bc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}
.bc-legend {
  display: flex;
  gap: 16px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 12px;
  color: var(--soft);
}
.bc-legend li,
.bc-tip span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.bc-legend i,
.bc-tip i {
  width: 10px;
  height: 10px;
  border-radius: 3px;
}
.bc-toggle {
  padding: 6px 12px;
  font-size: 12px;
}
.bc-box {
  position: relative;
  width: 100%;
}
.bc-box svg {
  display: block;
  overflow: visible;
}
.bc-grid line {
  stroke: rgba(255, 255, 255, 0.06);
}
.bc-grid text,
.bc-x {
  fill: var(--muted);
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
}
.bc-x.now {
  fill: var(--text);
  font-weight: 600;
}
.bc-base {
  stroke: rgba(255, 255, 255, 0.18);
}
.bc-mark line {
  stroke: var(--gold);
  stroke-dasharray: 3 4;
  opacity: 0.6;
}
.bc-mark text {
  fill: var(--gold);
  font-size: 10.5px;
}
path {
  transition: opacity 0.2s;
}
path.dim {
  opacity: 0.35;
}
.bc-hit {
  fill: transparent;
  cursor: pointer;
}
.bc-tip {
  position: absolute;
  top: 0;
  display: grid;
  gap: 4px;
  min-width: 170px;
  padding: 10px 12px;
  border: 1px solid var(--line-2);
  border-radius: 12px;
  background: #0d1528;
  box-shadow: 0 14px 30px -12px rgba(0, 0, 0, 0.8);
  font-size: 12px;
  color: var(--soft);
  transform: translateX(-50%);
  pointer-events: none;
}
.bc-tip strong {
  color: var(--text);
  font-weight: 500;
  text-transform: capitalize;
}
.bc-tip b {
  margin-left: auto;
  padding-left: 10px;
  color: var(--text);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.bc-tip small {
  color: var(--no);
}
.bc-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.bc-table th,
.bc-table td {
  padding: 8px 6px;
  border-bottom: 1px solid var(--line);
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.bc-table th:first-child,
.bc-table td:first-child {
  text-align: left;
  text-transform: capitalize;
}
.bc-table th {
  color: var(--muted);
  font-weight: 500;
}
.bc-table small {
  color: var(--no);
}
</style>

<script setup>
// Orçamento do casamento: fornecedores, evolução dos valores, o que já foi pago e o que falta.
// (Separado do Pix dos presentes: aqui são os gastos com fornecedores.)
import { computed, inject, ref } from 'vue';
import {
  Plus, Search, Download, Pencil, Trash2, X, Wallet, Handshake, CircleCheck, Hourglass, AlertTriangle,
  CalendarClock, ChevronDown, TrendingDown, TrendingUp, Phone, Settings2, PiggyBank,
} from 'lucide-vue-next';
import { deleteSupplier, setInstallmentPaid, setInstallmentsPaid, saveBudget } from '../api.js';
import { strip } from './seating.js';
import {
  STATUS, CATEGORIES, brl, fmtDay, today, summarize, installments, monthlySeries, byCategory, currentValue,
  firstValue, paidOf, remainingOf, unscheduledOf, nextInstallment, negotiation, suppliersCsv, parseMoney,
} from './budget.js';
import BudgetChart from './BudgetChart.vue';
import SupplierEditor from './SupplierEditor.vue';

const props = defineProps({ suppliers: Array, budget: Object });
const toast = inject('toast');

const tab = ref('resumo'); // resumo | fornecedores | pagamentos
const sum = computed(() => summarize(props.suppliers, props.budget));
const series = computed(() => monthlySeries(props.suppliers));
const cats = computed(() => byCategory(props.suppliers, props.budget));
const pctOf = (a, b) => (b ? Math.round((a / b) * 100) : 0);

// barra geral: pago | a pagar | livre do teto
const bar = computed(() => {
  const s = sum.value;
  const base = Math.max(s.teto, s.contracted) || 1;
  return {
    pago: (s.paid / base) * 100,
    aPagar: (s.remaining / base) * 100,
    over: s.teto && s.contracted > s.teto,
  };
});
const catMax = computed(() => Math.max(1, ...cats.value.map((c) => Math.max(c.contratado, c.previsto))));

/* ---------- Fornecedores ---------- */
const search = ref('');
const status = ref('todos');
const open = ref(new Set());
const visible = computed(() => {
  const q = strip(search.value);
  return props.suppliers.filter(
    (s) =>
      (status.value === 'todos' || s.status === status.value) &&
      (!q || strip(s.nome).includes(q) || strip(s.categoria).includes(q) || strip(s.contato).includes(q)),
  );
});
function toggle(id) {
  const set = new Set(open.value);
  set.has(id) ? set.delete(id) : set.add(id);
  open.value = set;
}
/* ---------- Cálculo com o que for selecionado ---------- */
// fornecedores: soma valores atuais, pagos, o que falta e a variação desde o primeiro orçamento
const selSup = ref(new Set());
function toggleSel(set, key) {
  const next = new Set(set.value);
  next.has(key) ? next.delete(key) : next.add(key);
  set.value = next;
}
const toggleSup = (id) => toggleSel(selSup, id);
const pickedSup = computed(() => props.suppliers.filter((s) => selSup.value.has(s.id)));
const supCalc = computed(() => {
  const list = pickedSup.value;
  const atual = list.reduce((n, s) => n + currentValue(s), 0);
  const primeiro = list.reduce((n, s) => n + (firstValue(s) || currentValue(s)), 0);
  const pago = list.reduce((n, s) => n + paidOf(s), 0);
  return { n: list.length, atual, primeiro, pago, falta: Math.max(0, atual - pago), variacao: atual - primeiro };
});
const allVisibleSelected = computed(() => visible.value.length > 0 && visible.value.every((s) => selSup.value.has(s.id)));
function selectAllVisible() {
  selSup.value = allVisibleSelected.value ? new Set() : new Set(visible.value.map((s) => s.id));
}

const editing = ref(null); // null fechado | {} novo | fornecedor
async function remove(s) {
  if (!window.confirm(`Excluir "${s.nome}" e todas as parcelas registradas?`)) return;
  try {
    await deleteSupplier(s.id);
    toast('Fornecedor excluído');
  } catch {
    toast('Não foi possível excluir', 'err');
  }
}

/* ---------- Pagamentos ---------- */
const payFilter = ref('abertas'); // abertas | pagas | todas
const allInst = computed(() => installments(props.suppliers.filter((s) => s.status !== 'descartado')));
const t = computed(() => today());
const groups = computed(() => {
  const list = allInst.value.filter((p) => (payFilter.value === 'todas' ? true : payFilter.value === 'pagas' ? p.pago : !p.pago));
  if (payFilter.value === 'pagas') return [{ key: 'pagas', title: 'Pagas', items: [...list].reverse() }];
  const late = list.filter((p) => !p.pago && p.vencimento < t.value);
  const rest = list.filter((p) => p.pago || p.vencimento >= t.value);
  // agrupa por mês de vencimento
  const months = new Map();
  for (const p of rest) {
    const k = (p.vencimento || '').slice(0, 7);
    if (!months.has(k)) months.set(k, []);
    months.get(k).push(p);
  }
  const out = [];
  if (late.length) out.push({ key: 'late', title: 'Em atraso', items: late, late: true });
  for (const [k, items] of months)
    out.push({
      key: k,
      title: k ? new Date(`${k}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) : 'Sem data',
      items,
    });
  return out;
});
// parcelas: soma o que for marcado (ex.: "quanto sai este mês desses três?")
const selPay = ref(new Set());
const payKey = (p) => `${p.supplier.id}:${p.id}`;
const togglePay = (key) => toggleSel(selPay, key);
const shownInst = computed(() => groups.value.flatMap((g) => g.items));
const pickedPay = computed(() => allInst.value.filter((p) => selPay.value.has(payKey(p))));
const payCalc = computed(() => {
  const list = pickedPay.value;
  const total = list.reduce((n, p) => n + p.valor, 0);
  const pagas = list.filter((p) => p.pago).reduce((n, p) => n + p.valor, 0);
  return { n: list.length, total, pagas, aPagar: total - pagas, abertas: list.filter((p) => !p.pago).length };
});
const allPaySelected = computed(() => shownInst.value.length > 0 && shownInst.value.every((p) => selPay.value.has(payKey(p))));
function selectAllPay() {
  selPay.value = allPaySelected.value ? new Set() : new Set(shownInst.value.map(payKey));
}
function selectGroup(g) {
  const keys = g.items.map(payKey);
  const all = keys.every((k) => selPay.value.has(k));
  const next = new Set(selPay.value);
  keys.forEach((k) => (all ? next.delete(k) : next.add(k)));
  selPay.value = next;
}
const bulkBusy = ref(false);
async function markSelectedPaid() {
  const open = pickedPay.value.filter((p) => !p.pago);
  if (!open.length) return;
  if (!window.confirm(`Marcar ${open.length} parcela(s), somando ${brl(payCalc.value.aPagar)}, como pagas hoje?`)) return;
  bulkBusy.value = true;
  try {
    const bySupplier = new Map();
    for (const p of open) {
      if (!bySupplier.has(p.supplier.id)) bySupplier.set(p.supplier.id, { supplier: p.supplier, ids: [] });
      bySupplier.get(p.supplier.id).ids.push(p.id);
    }
    await Promise.all([...bySupplier.values()].map(({ supplier, ids }) => setInstallmentsPaid(supplier, ids, true, today())));
    toast(`${open.length} parcela(s) marcadas como pagas`);
    selPay.value = new Set();
  } catch {
    toast('Não foi possível atualizar', 'err');
  } finally {
    bulkBusy.value = false;
  }
}

const busyPay = ref('');
async function markPaid(p, pago) {
  busyPay.value = p.id;
  try {
    await setInstallmentPaid(p.supplier, p.id, pago, today());
    toast(pago ? `${brl(p.valor)} para ${p.supplier.nome} marcado como pago` : 'Pagamento desmarcado');
  } catch {
    toast('Não foi possível atualizar', 'err');
  } finally {
    busyPay.value = '';
  }
}
const daysTo = (d) => Math.round((new Date(`${d}T12:00:00`) - new Date(`${t.value}T12:00:00`)) / 86400000);
function dueText(p) {
  if (p.pago) return p.pagoEm ? `pago em ${fmtDay(p.pagoEm)}` : 'pago';
  const n = daysTo(p.vencimento);
  if (n < 0) return `venceu há ${-n} dia${n === -1 ? '' : 's'}`;
  if (n === 0) return 'vence hoje';
  if (n === 1) return 'vence amanhã';
  return n <= 30 ? `vence em ${n} dias` : `vence ${fmtDay(p.vencimento)}`;
}

/* ---------- Orçamento previsto (teto e por categoria) ---------- */
const plan = ref(null);
const planBusy = ref(false);
const asText = (v) => (v ? String(Number(v).toFixed(2)).replace('.', ',') : '');
const num = parseMoney;
function openPlan() {
  const prev = props.budget?.previsto || {};
  const names = [...new Set([...Object.keys(prev), ...props.suppliers.map((s) => s.categoria).filter(Boolean)])];
  plan.value = {
    teto: asText(props.budget?.teto),
    rows: names.map((c) => ({ categoria: c, valor: asText(prev[c]) })),
  };
  if (!plan.value.rows.length) plan.value.rows.push({ categoria: '', valor: '' });
}
const planSum = computed(() => (plan.value ? plan.value.rows.reduce((n, r) => n + num(r.valor), 0) : 0));
async function savePlan() {
  planBusy.value = true;
  try {
    const previsto = {};
    for (const r of plan.value.rows) if (r.categoria.trim()) previsto[r.categoria.trim()] = num(r.valor);
    await saveBudget({ teto: num(plan.value.teto), previsto });
    toast('Orçamento previsto atualizado');
    plan.value = null;
  } catch {
    toast('Não foi possível salvar', 'err');
  } finally {
    planBusy.value = false;
  }
}

function exportCsv() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([suppliersCsv(props.suppliers)], { type: 'text/csv;charset=utf-8' }));
  a.download = `orcamento-casamento-${today()}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const pctText = (x) => `${x > 0 ? '+' : ''}${(x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const waLink = (tel) => {
  const d = String(tel || '').replace(/\D/g, '');
  return d.length >= 10 ? `https://wa.me/${d.startsWith('55') ? d : '55' + d}` : '';
};
</script>

<template>
  <section :class="['bp', { 'has-calc': (tab === 'fornecedores' && supCalc.n) || (tab === 'pagamentos' && payCalc.n) }]">
    <div class="section-head">
      <div>
        <p class="eyebrow">Fornecedores e pagamentos</p>
        <h1>Orçamento</h1>
        <p>Quanto foi contratado, o que já saiu do bolso e o que ainda vem pela frente.</p>
      </div>
      <div class="segmented">
        <button :class="{ on: tab === 'resumo' }" @click="tab = 'resumo'"><Wallet :size="15" /> Resumo</button>
        <button :class="{ on: tab === 'fornecedores' }" @click="tab = 'fornecedores'"><Handshake :size="15" /> Fornecedores</button>
        <button :class="{ on: tab === 'pagamentos' }" @click="tab = 'pagamentos'"><CalendarClock :size="15" /> Pagamentos</button>
      </div>
    </div>

    <Transition name="adm-panel" mode="out-in">
      <!-- ================= Resumo ================= -->
      <div v-if="tab === 'resumo'" key="resumo">
        <div v-if="!suppliers.length" class="empty">
          <Wallet :size="26" />
          <p>Nenhum fornecedor cadastrado ainda.</p>
          <p>Comece pelo <b>orçamento previsto</b> e depois cadastre cada fornecedor com os valores e as parcelas.</p>
          <div class="bp-empty-actions">
            <button class="b" type="button" @click="openPlan"><Settings2 :size="15" /> Orçamento previsto</button>
            <button class="b gold" type="button" @click="editing = {}"><Plus :size="15" /> Novo fornecedor</button>
          </div>
        </div>
        <template v-else>
          <div class="bp-kpis">
            <article class="card bp-kpi rise" style="--i: 0">
              <span class="bp-ic accent"><PiggyBank :size="18" /></span>
              <span class="bp-kpi-label">Orçamento previsto</span>
              <strong class="bp-money">{{ sum.teto ? brl(sum.teto) : '—' }}</strong>
              <button class="bp-link" type="button" @click="openPlan">{{ sum.teto ? 'Ajustar' : 'Definir teto' }}</button>
            </article>
            <article class="card bp-kpi rise" style="--i: 1">
              <span class="bp-ic gold"><Handshake :size="18" /></span>
              <span class="bp-kpi-label">Contratado</span>
              <strong class="bp-money">{{ brl(sum.contracted) }}</strong>
              <small :class="{ bad: sum.teto && sum.contracted > sum.teto }">
                <template v-if="sum.teto">{{ pctOf(sum.contracted, sum.teto) }}% do previsto</template>
                <template v-else>{{ suppliers.filter((s) => s.status === 'contratado').length }} fornecedores</template>
              </small>
            </article>
            <article class="card bp-kpi rise" style="--i: 2">
              <span class="bp-ic paid"><CircleCheck :size="18" /></span>
              <span class="bp-kpi-label">Já pago</span>
              <strong class="bp-money">{{ brl(sum.paid) }}</strong>
              <small>{{ pctOf(sum.paid, sum.contracted) }}% do contratado</small>
            </article>
            <article class="card bp-kpi rise" style="--i: 3">
              <span class="bp-ic due"><Hourglass :size="18" /></span>
              <span class="bp-kpi-label">Falta pagar</span>
              <strong class="bp-money">{{ brl(sum.remaining) }}</strong>
              <small>{{ brl(sum.soonValue) }} nos próximos 30 dias</small>
            </article>
          </div>

          <!-- barra geral -->
          <div class="card bp-bar rise" style="--i: 4">
            <div class="bp-bar-track" role="img" :aria-label="`Pago ${brl(sum.paid)}, a pagar ${brl(sum.remaining)}`">
              <span class="pago" :style="{ width: bar.pago + '%' }"></span>
              <span class="apagar" :style="{ width: bar.aPagar + '%' }"></span>
            </div>
            <div class="bp-bar-legend">
              <span><i class="pago"></i> Pago {{ brl(sum.paid) }}</span>
              <span><i class="apagar"></i> A pagar {{ brl(sum.remaining) }}</span>
              <span v-if="sum.teto && sum.free >= 0"><i class="livre"></i> Livre no orçamento {{ brl(sum.free) }}</span>
              <span v-else-if="sum.teto" class="bad"><AlertTriangle :size="13" /> {{ brl(-sum.free) }} acima do previsto</span>
            </div>
          </div>

          <!-- alertas -->
          <div v-if="sum.overdue.length || sum.soon.length || sum.unscheduled > 0 || sum.quoting" class="bp-alerts">
            <button v-if="sum.overdue.length" class="card bp-alert late rise" style="--i: 5" @click="tab = 'pagamentos'">
              <AlertTriangle :size="18" />
              <div>
                <strong>{{ sum.overdue.length }} pagamento{{ sum.overdue.length > 1 ? 's' : '' }} em atraso</strong>
                <small>{{ brl(sum.overdueValue) }} · {{ sum.overdue.map((p) => p.supplier.nome).slice(0, 2).join(', ') }}</small>
              </div>
            </button>
            <button v-if="sum.soon.length" class="card bp-alert rise" style="--i: 6" @click="tab = 'pagamentos'">
              <CalendarClock :size="18" />
              <div>
                <strong>{{ sum.soon.length }} vencimento{{ sum.soon.length > 1 ? 's' : '' }} em 30 dias</strong>
                <small>Próximo: {{ sum.soon[0].supplier.nome }} · {{ brl(sum.soon[0].valor) }} em {{ fmtDay(sum.soon[0].vencimento) }}</small>
              </div>
            </button>
            <button v-if="sum.unscheduled > 0" class="card bp-alert rise" style="--i: 7" @click="tab = 'fornecedores'">
              <Hourglass :size="18" />
              <div>
                <strong>{{ brl(sum.unscheduled) }} sem parcela definida</strong>
                <small>Valores contratados que ainda não têm data de pagamento</small>
              </div>
            </button>
            <button v-if="sum.quoting" class="card bp-alert rise" style="--i: 8" @click="(status = 'orcando'), (tab = 'fornecedores')">
              <Handshake :size="18" />
              <div>
                <strong>{{ sum.quoting }} em orçamento</strong>
                <small>{{ brl(sum.quotingValue) }} em propostas ainda não fechadas</small>
              </div>
            </button>
          </div>

          <div class="bp-grid">
            <article class="card bp-box rise" style="--i: 9">
              <header>
                <h2>Pagamentos por mês</h2>
                <small class="muted">pagos pela data do pagamento; a pagar pelo vencimento</small>
              </header>
              <BudgetChart v-if="series.length" :series="series" />
              <p v-else class="muted">Cadastre parcelas nos fornecedores contratados para ver o calendário.</p>
            </article>

            <article class="card bp-box rise" style="--i: 10">
              <header>
                <h2>Por categoria</h2>
                <button class="bp-link" type="button" @click="openPlan">Previsto por categoria</button>
              </header>
              <ul v-if="cats.length" class="bp-cats">
                <li v-for="c in cats" :key="c.categoria">
                  <div class="bp-cat-top">
                    <span>{{ c.categoria }}</span>
                    <b :class="{ bad: c.previsto && c.contratado > c.previsto }">
                      {{ brl(c.contratado) }}<small v-if="c.previsto"> / {{ brl(c.previsto) }}</small>
                    </b>
                  </div>
                  <div class="bp-cat-track" :title="`Pago ${brl(c.pago)} de ${brl(c.contratado)}`">
                    <span class="ctr" :style="{ width: (c.contratado / catMax) * 100 + '%' }">
                      <span class="pago" :style="{ width: c.contratado ? (c.pago / c.contratado) * 100 + '%' : 0 }"></span>
                    </span>
                    <i v-if="c.previsto" class="plan" :style="{ left: (c.previsto / catMax) * 100 + '%' }"></i>
                  </div>
                </li>
              </ul>
              <p v-else class="muted">Sem fornecedores contratados ainda.</p>
              <p class="bp-cats-note muted"><i class="pago"></i> pago <i class="ctr"></i> contratado <i class="plan"></i> previsto</p>
            </article>
          </div>

          <article v-if="sum.savings > 0" class="card bp-save rise" style="--i: 11">
            <TrendingDown :size="18" />
            <div>
              <strong>{{ brl(sum.savings) }} economizados em negociação</strong>
              <small class="muted">Diferença entre o primeiro orçamento e o valor fechado de cada fornecedor.</small>
            </div>
          </article>
        </template>
      </div>

      <!-- ================= Fornecedores ================= -->
      <div v-else-if="tab === 'fornecedores'" key="fornecedores">
        <div class="card bp-toolbar">
          <label class="search">
            <Search :size="16" />
            <input v-model="search" placeholder="Buscar fornecedor, categoria ou contato" />
          </label>
          <div class="segmented">
            <button :class="{ on: status === 'todos' }" @click="status = 'todos'">Todos</button>
            <button v-for="(st, k) in STATUS" :key="k" :class="{ on: status === k }" @click="status = k">{{ st.label }}</button>
          </div>
          <button class="b" type="button" @click="exportCsv"><Download :size="15" /> Exportar</button>
          <button class="b gold" type="button" @click="editing = {}"><Plus :size="15" /> Novo fornecedor</button>
        </div>
        <p v-if="visible.length" class="bp-sel-hint muted">
          Marque os fornecedores para somar.
          <button class="bp-link" type="button" @click="selectAllVisible">{{ allVisibleSelected ? 'Desmarcar todos' : 'Marcar todos da lista' }}</button>
        </p>

        <div v-if="!visible.length" class="empty">
          <Handshake :size="26" />
          <p>{{ suppliers.length ? 'Nenhum fornecedor com esse filtro.' : 'Nenhum fornecedor cadastrado ainda.' }}</p>
        </div>
        <ul v-else class="bp-list">
          <li
            v-for="(s, i) in visible"
            :key="s.id"
            :class="['card bp-sup rise', s.status, { open: open.has(s.id), picked: selSup.has(s.id) }]"
            :style="{ '--i': Math.min(i, 12) }"
          >
            <div class="bp-sup-row">
            <label class="bp-sel" :title="selSup.has(s.id) ? 'Tirar do cálculo' : 'Incluir no cálculo'">
              <input type="checkbox" :checked="selSup.has(s.id)" :aria-label="`Incluir ${s.nome} no cálculo`" @change="toggleSup(s.id)" />
            </label>
            <button class="bp-sup-head" type="button" :aria-expanded="open.has(s.id)" @click="toggle(s.id)">
              <div class="bp-sup-main">
                <strong>{{ s.nome }}</strong>
                <small>{{ s.categoria || 'Sem categoria' }}</small>
              </div>
              <span :class="['bp-pill', STATUS[s.status]?.tone]">{{ STATUS[s.status]?.label }}</span>
              <div class="bp-sup-prog">
                <div class="bp-mini"><span :style="{ width: currentValue(s) ? (paidOf(s) / currentValue(s)) * 100 + '%' : 0 }"></span></div>
                <small>{{ brl(paidOf(s)) }} de {{ brl(currentValue(s)) }}</small>
              </div>
              <div class="bp-sup-next">
                <template v-if="s.status === 'contratado' && nextInstallment(s)">
                  <small>próximo</small>
                  <span :class="{ bad: nextInstallment(s).vencimento < today() }">{{ fmtDay(nextInstallment(s).vencimento) }}</span>
                </template>
                <template v-else-if="s.status === 'contratado' && !remainingOf(s)"><span class="ok">Quitado</span></template>
              </div>
              <ChevronDown :size="16" class="bp-chev" />
            </button>
            </div>

            <div v-if="open.has(s.id)" class="bp-sup-body">
              <div class="bp-sup-cols">
                <div>
                  <h3>Evolução do valor</h3>
                  <ol class="bp-vals">
                    <li v-for="(v, k) in s.valores" :key="k" :class="{ last: k === s.valores.length - 1 }">
                      <b>{{ brl(v.valor) }}</b>
                      <small>{{ fmtDay(v.data, { day: '2-digit', month: 'short', year: 'numeric' }) }}<template v-if="v.nota"> · {{ v.nota }}</template></small>
                    </li>
                  </ol>
                  <p v-if="negotiation(s)" :class="['bp-neg', negotiation(s).diff < 0 ? 'down' : 'up']">
                    <TrendingDown v-if="negotiation(s).diff < 0" :size="14" /><TrendingUp v-else :size="14" />
                    {{ brl(firstValue(s)) }} → {{ brl(currentValue(s)) }} ({{ pctText(negotiation(s).pct) }})
                  </p>
                </div>
                <div>
                  <h3>Parcelas</h3>
                  <ul v-if="s.parcelas?.length" class="bp-inst">
                    <li v-for="p in s.parcelas" :key="p.id" :class="{ paid: p.pago, late: !p.pago && p.vencimento < today() }">
                      <button
                        type="button"
                        class="bp-check"
                        :aria-pressed="p.pago"
                        :disabled="busyPay === p.id"
                        :title="p.pago ? 'Desmarcar pagamento' : 'Marcar como pago hoje'"
                        @click="markPaid({ ...p, supplier: s }, !p.pago)"
                      >
                        <CircleCheck :size="16" />
                      </button>
                      <span>{{ p.descricao || 'Parcela' }}<small>{{ dueText(p) }}<template v-if="p.forma"> · {{ p.forma }}</template></small></span>
                      <b>{{ brl(p.valor) }}</b>
                    </li>
                  </ul>
                  <p v-else class="muted">Nenhuma parcela cadastrada.</p>
                  <p v-if="unscheduledOf(s) > 0" class="bp-warn">{{ brl(unscheduledOf(s)) }} ainda sem parcela</p>
                </div>
              </div>
              <p v-if="s.obs" class="bp-obs">{{ s.obs }}</p>
              <div class="bp-sup-actions">
                <span v-if="s.contato || s.telefone" class="muted"><Phone :size="13" /> {{ [s.contato, s.telefone].filter(Boolean).join(' · ') }}</span>
                <a v-if="waLink(s.telefone)" class="b" :href="waLink(s.telefone)" target="_blank" rel="noopener noreferrer">WhatsApp</a>
                <button class="b" type="button" @click="editing = s"><Pencil :size="14" /> Editar</button>
                <button class="b icon danger" type="button" title="Excluir" @click="remove(s)"><Trash2 :size="14" /></button>
              </div>
            </div>
          </li>
        </ul>
      </div>

      <!-- ================= Pagamentos ================= -->
      <div v-else key="pagamentos">
        <div class="card bp-toolbar">
          <div class="segmented">
            <button :class="{ on: payFilter === 'abertas' }" @click="payFilter = 'abertas'">A pagar</button>
            <button :class="{ on: payFilter === 'pagas' }" @click="payFilter = 'pagas'">Pagas</button>
            <button :class="{ on: payFilter === 'todas' }" @click="payFilter = 'todas'">Todas</button>
          </div>
          <span class="muted bp-tool-note">
            Círculo: marca como pago hoje. Quadrado: inclui no cálculo.
            <button class="bp-link" type="button" @click="selectAllPay">{{ allPaySelected ? 'Desmarcar todas' : 'Marcar todas da lista' }}</button>
          </span>
        </div>
        <div v-if="!groups.length || !groups.some((g) => g.items.length)" class="empty">
          <CalendarClock :size="26" />
          <p>{{ payFilter === 'pagas' ? 'Nenhum pagamento registrado ainda.' : 'Nenhuma parcela a pagar.' }}</p>
        </div>
        <div v-for="g in groups" v-else :key="g.key" class="bp-group">
          <h3 :class="{ late: g.late }">
            <AlertTriangle v-if="g.late" :size="14" /> {{ g.title }}
            <button class="bp-link bp-group-sel" type="button" @click="selectGroup(g)">somar o mês</button>
            <small>{{ brl(g.items.reduce((n, p) => n + p.valor, 0)) }}</small>
          </h3>
          <ul class="bp-pay">
            <li
              v-for="p in g.items"
              :key="p.supplier.id + p.id"
              :class="['card', { paid: p.pago, late: !p.pago && p.vencimento < t, picked: selPay.has(payKey(p)) }]"
            >
              <label class="bp-sel" :title="selPay.has(payKey(p)) ? 'Tirar do cálculo' : 'Incluir no cálculo'">
                <input
                  type="checkbox"
                  :checked="selPay.has(payKey(p))"
                  :aria-label="`Incluir ${p.supplier.nome}, ${p.descricao || 'parcela'}, no cálculo`"
                  @change="togglePay(payKey(p))"
                />
              </label>
              <button
                type="button"
                class="bp-check"
                :aria-pressed="p.pago"
                :disabled="busyPay === p.id"
                :title="p.pago ? 'Desmarcar pagamento' : 'Marcar como pago hoje'"
                @click="markPaid(p, !p.pago)"
              >
                <CircleCheck :size="18" />
              </button>
              <div class="bp-pay-main">
                <strong>{{ p.supplier.nome }}</strong>
                <small>{{ p.descricao || 'Parcela' }}<template v-if="p.forma"> · {{ p.forma }}</template></small>
              </div>
              <span :class="['bp-due', { bad: !p.pago && p.vencimento < t }]">{{ dueText(p) }}</span>
              <b class="bp-money">{{ brl(p.valor) }}</b>
            </li>
          </ul>
        </div>
      </div>
    </Transition>

    <!-- Totais do que foi selecionado -->
    <Transition name="bp-calc">
      <aside v-if="tab === 'fornecedores' && supCalc.n" class="bp-calc" aria-live="polite">
        <div class="bp-calc-head">
          <strong>{{ supCalc.n }} fornecedor{{ supCalc.n > 1 ? 'es' : '' }}</strong>
          <button class="b icon" type="button" title="Limpar seleção" @click="selSup = new Set()"><X :size="15" /></button>
        </div>
        <dl>
          <div><dt>Valor atual</dt><dd class="bp-money">{{ brl(supCalc.atual) }}</dd></div>
          <div><dt>Já pago</dt><dd class="bp-money">{{ brl(supCalc.pago) }}</dd></div>
          <div><dt>Falta pagar</dt><dd class="bp-money">{{ brl(supCalc.falta) }}</dd></div>
          <div>
            <dt>Desde o 1º orçamento</dt>
            <dd :class="['bp-money', supCalc.variacao < 0 ? 'down' : supCalc.variacao > 0 ? 'up' : '']">
              {{ supCalc.variacao > 0 ? '+' : supCalc.variacao < 0 ? '−' : '' }}{{ brl(Math.abs(supCalc.variacao)) }}
            </dd>
          </div>
          <div v-if="sum.teto"><dt>Do orçamento previsto</dt><dd class="bp-money">{{ pctOf(supCalc.atual, sum.teto) }}%</dd></div>
        </dl>
      </aside>
      <aside v-else-if="tab === 'pagamentos' && payCalc.n" class="bp-calc" aria-live="polite">
        <div class="bp-calc-head">
          <strong>{{ payCalc.n }} parcela{{ payCalc.n > 1 ? 's' : '' }}</strong>
          <button class="b icon" type="button" title="Limpar seleção" @click="selPay = new Set()"><X :size="15" /></button>
        </div>
        <dl>
          <div><dt>Total</dt><dd class="bp-money">{{ brl(payCalc.total) }}</dd></div>
          <div><dt>Já pagas</dt><dd class="bp-money">{{ brl(payCalc.pagas) }}</dd></div>
          <div><dt>A pagar</dt><dd class="bp-money">{{ brl(payCalc.aPagar) }}</dd></div>
        </dl>
        <button v-if="payCalc.abertas" class="b gold" type="button" :disabled="bulkBusy" @click="markSelectedPaid">
          <CircleCheck :size="15" /> {{ bulkBusy ? 'Salvando…' : `Marcar ${payCalc.abertas} como paga${payCalc.abertas > 1 ? 's' : ''}` }}
        </button>
      </aside>
    </Transition>

    <SupplierEditor v-if="editing" :supplier="editing" @close="editing = null" />

    <!-- Orçamento previsto -->
    <Teleport to="body">
      <Transition name="adm-pop">
        <div v-if="plan" class="adm adm-modal-backdrop">
          <div class="adm-modal" role="dialog" aria-modal="true" aria-labelledby="bp-plan-title">
            <button class="b icon close" type="button" aria-label="Fechar" @click="plan = null"><X :size="18" /></button>
            <p class="eyebrow">Orçamento</p>
            <h2 id="bp-plan-title">Orçamento previsto</h2>
            <form class="bp-plan" @submit.prevent="savePlan">
              <label class="field">
                Teto total (R$)
                <input v-model="plan.teto" inputmode="decimal" placeholder="Ex.: 80.000,00" />
              </label>
              <p class="muted bp-plan-hint">Quanto vocês pretendem gastar em cada categoria (opcional).</p>
              <div v-for="(r, i) in plan.rows" :key="i" class="bp-plan-row">
                <input v-model="r.categoria" list="bp-cats" placeholder="Categoria" aria-label="Categoria" />
                <input v-model="r.valor" inputmode="decimal" placeholder="R$" aria-label="Valor previsto" />
                <button class="b icon danger" type="button" title="Remover" @click="plan.rows.splice(i, 1)"><Trash2 :size="14" /></button>
              </div>
              <datalist id="bp-cats"><option v-for="c in CATEGORIES" :key="c" :value="c" /></datalist>
              <button class="b bp-plan-add" type="button" @click="plan.rows.push({ categoria: '', valor: '' })"><Plus :size="14" /> Categoria</button>
              <p class="muted bp-plan-hint">Soma das categorias: <b>{{ brl(planSum) }}</b></p>
              <button class="b primary" type="submit" :disabled="planBusy">{{ planBusy ? 'Salvando…' : 'Salvar' }}</button>
            </form>
          </div>
        </div>
      </Transition>
    </Teleport>
  </section>
</template>

<style scoped>
.bp {
  --pago: #b8893a;
  --apagar: #6a84d0;
}
.bp-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 14px;
}
.bp-kpi {
  display: grid;
  gap: 2px;
  align-content: start;
  padding: 18px;
}
/* valores em sans, mais legíveis que o serifado fino */
.bp-money {
  font-family: 'DM Sans', sans-serif;
  font-weight: 600;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
  color: var(--text);
}
.bp-kpi strong {
  margin: 2px 0 1px;
  font-size: 1.6rem;
  line-height: 1.2;
}
.bp-kpi-label {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--soft);
}
.bp-kpi small {
  font-size: 12.5px;
  color: var(--soft);
}
.bad {
  color: var(--no) !important;
}
.ok {
  color: var(--ok);
}
.bp-ic {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  margin-bottom: 10px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--c) 16%, transparent);
  color: var(--c);
}
.bp-ic.accent {
  --c: var(--accent);
}
.bp-ic.gold {
  --c: var(--gold);
}
.bp-ic.paid {
  --c: #d4a85a;
}
.bp-ic.due {
  --c: #8ea2e0;
}
.bp-link {
  justify-self: start;
  margin-top: 4px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--gold);
  font-size: 12px;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.bp-empty-actions {
  display: flex;
  gap: 10px;
  margin-top: 6px;
}

/* barra geral */
.bp-bar {
  padding: 16px 18px;
  margin-bottom: 14px;
}
.bp-bar-track {
  display: flex;
  gap: 2px;
  height: 14px;
  overflow: hidden;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.06);
}
.bp-bar-track span {
  height: 100%;
  transition: width 0.9s var(--ease);
}
.bp-bar-track .pago {
  background: var(--pago);
  border-radius: 999px 0 0 999px;
}
.bp-bar-track .apagar {
  background: var(--apagar);
}
.bp-bar-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 20px;
  margin-top: 10px;
  font-size: 12px;
  color: var(--soft);
}
.bp-bar-legend span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.bp-bar-legend i,
.bp-cats-note i {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 3px;
}
i.pago {
  background: var(--pago);
}
i.apagar {
  background: var(--apagar);
}
i.livre {
  background: rgba(255, 255, 255, 0.12);
}

/* alertas */
.bp-alerts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}
.bp-alert {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 14px 16px;
  color: var(--soft);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.2s;
}
.bp-alert:hover {
  border-color: var(--line-2);
}
.bp-alert svg {
  flex: none;
  margin-top: 2px;
  color: var(--gold);
}
.bp-alert.late svg,
.bp-alert.late strong {
  color: var(--no);
}
.bp-alert strong {
  display: block;
  color: var(--text);
  font-size: 13.5px;
  font-weight: 500;
}
.bp-alert small {
  font-size: 12px;
  color: var(--muted);
}

.bp-grid {
  display: grid;
  grid-template-columns: 1.4fr 1fr;
  gap: 14px;
}
.bp-box {
  padding: 18px;
  min-width: 0;
}
.bp-box header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 4px 12px;
  margin-bottom: 12px;
}
.bp-box h2 {
  font-size: 1.25rem;
}
.bp-box header small {
  font-size: 11.5px;
}

/* categorias */
.bp-cats {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.bp-cat-top {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 5px;
  font-size: 13px;
}
.bp-cat-top b {
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.bp-cat-top small {
  color: var(--muted);
  font-weight: 400;
}
.bp-cat-track {
  position: relative;
  height: 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.05);
}
.bp-cat-track .ctr {
  display: block;
  height: 100%;
  overflow: hidden;
  border-radius: 999px;
  background: color-mix(in srgb, var(--pago) 32%, transparent);
}
.bp-cat-track .pago {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--pago);
}
.bp-cat-track .plan {
  position: absolute;
  top: -3px;
  width: 2px;
  height: 14px;
  margin-left: -1px;
  border-radius: 2px;
  background: var(--text);
  opacity: 0.75;
}
.bp-cats-note {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 14px 0 0;
  font-size: 11.5px;
}
.bp-cats-note i.ctr {
  background: color-mix(in srgb, var(--pago) 32%, transparent);
  margin-left: 8px;
}
.bp-cats-note i.plan {
  width: 2px;
  height: 12px;
  margin-left: 8px;
  background: var(--text);
}
.bp-save {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 14px;
  padding: 14px 18px;
}
.bp-save svg {
  color: var(--ok);
}
.bp-save strong {
  display: block;
  font-weight: 500;
}
.bp-save small {
  font-size: 12px;
}

/* fornecedores */
.bp-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  margin-bottom: 14px;
  padding: 14px;
}
.bp-tool-note {
  font-size: 12px;
}
.bp-list {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.bp-sup {
  padding: 0;
  overflow: hidden;
}
.bp-sup.descartado {
  opacity: 0.6;
}
.bp-sup-head {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) auto minmax(150px, 1fr) 76px 18px;
  align-items: center;
  gap: 16px;
  width: 100%;
  padding: 14px 16px;
  border: 0;
  background: none;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.bp-sup-main strong {
  display: block;
  font-size: 14.5px;
  font-weight: 500;
}
.bp-sup-main small,
.bp-sup-prog small,
.bp-sup-next small {
  display: block;
  font-size: 12px;
  color: var(--muted);
}
.bp-pill {
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 11px;
  white-space: nowrap;
  background: rgba(255, 255, 255, 0.06);
  color: var(--soft);
}
.bp-pill.ok {
  background: rgba(127, 202, 160, 0.14);
  color: var(--ok);
}
.bp-pill.wait {
  background: rgba(217, 191, 143, 0.14);
  color: var(--gold);
}
.bp-mini {
  height: 6px;
  margin-bottom: 5px;
  overflow: hidden;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.07);
}
.bp-mini span {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: var(--pago);
}
.bp-sup-next {
  font-size: 13px;
  text-align: right;
}
.bp-chev {
  color: var(--muted);
  transition: transform 0.3s var(--ease);
}
.bp-sup.open .bp-chev {
  transform: rotate(180deg);
}
.bp-sup-body {
  padding: 4px 16px 16px;
  border-top: 1px solid var(--line);
}
.bp-sup-cols {
  display: grid;
  grid-template-columns: 1fr 1.3fr;
  gap: 24px;
  padding-top: 14px;
}
.bp-sup-body h3 {
  margin-bottom: 10px;
  font-family: 'DM Sans', sans-serif;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--gold);
}
.bp-vals {
  display: grid;
  gap: 10px;
  margin: 0;
  padding: 0 0 0 16px;
  border-left: 1px solid var(--line-2);
  list-style: none;
}
.bp-vals li {
  position: relative;
}
.bp-vals li::before {
  content: '';
  position: absolute;
  left: -21px;
  top: 5px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--panel);
  border: 1px solid var(--muted);
}
.bp-vals li.last::before {
  background: var(--gold);
  border-color: var(--gold);
}
.bp-vals b {
  display: block;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.bp-vals li:not(.last) b {
  color: var(--muted);
  font-weight: 400;
}
.bp-vals small {
  font-size: 12px;
  color: var(--muted);
}
.bp-neg {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 12px !important;
  font-size: 12.5px;
}
.bp-neg.down {
  color: var(--ok);
}
.bp-neg.up {
  color: var(--wait);
}
.bp-inst,
.bp-pay {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.bp-inst li {
  display: grid;
  grid-template-columns: 30px 1fr auto;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.bp-inst small,
.bp-pay-main small {
  display: block;
  font-size: 11.5px;
  color: var(--muted);
}
.bp-inst b {
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.bp-inst li.late small {
  color: var(--no);
}
.bp-check {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 1px dashed var(--line-2);
  border-radius: 50%;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
  transition:
    background 0.25s,
    color 0.25s,
    transform 0.3s var(--ease);
}
.bp-check:hover {
  color: var(--text);
}
.bp-check[aria-pressed='true'] {
  border: 0;
  background: color-mix(in srgb, var(--pago) 24%, transparent);
  color: #e3b867;
  transform: scale(1.05);
}
.paid b,
.paid .bp-pay-main strong {
  color: var(--soft);
}
.bp-warn {
  margin-top: 8px !important;
  font-size: 12px;
  color: var(--wait);
}
.bp-obs {
  margin-top: 14px !important;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(0, 0, 0, 0.2);
  font-size: 13px;
  color: var(--soft);
  white-space: pre-line;
}
.bp-sup-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}
.bp-sup-actions > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-right: auto;
  font-size: 12.5px;
}

/* pagamentos */
.bp-group {
  margin-bottom: 18px;
}
.bp-group h3 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  font-family: 'DM Sans', sans-serif;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--soft);
}
.bp-group h3.late {
  color: var(--no);
}
.bp-group h3 small {
  margin-left: auto;
  font-weight: 500;
  letter-spacing: 0;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.bp-pay li {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 12px 14px;
}
.bp-pay li.late {
  border-color: color-mix(in srgb, var(--no) 40%, transparent);
}
.bp-pay-main {
  flex: 1;
  min-width: 0;
}
.bp-pay-main strong {
  display: block;
  font-size: 14px;
  font-weight: 500;
}
.bp-due {
  font-size: 12px;
  color: var(--muted);
  white-space: nowrap;
}
.bp-pay b {
  min-width: 110px;
  font-size: 1rem;
  font-weight: 600;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

/* seleção para o cálculo */
.bp.has-calc {
  padding-bottom: 150px;
}
.bp-sup-row {
  display: flex;
  align-items: center;
}
.bp-sup-row .bp-sup-head {
  flex: 1;
  min-width: 0;
  padding-left: 6px;
}
.bp-sel {
  display: grid;
  place-items: center;
  flex: none;
  width: 44px;
  align-self: stretch;
  cursor: pointer;
}
.bp-sup-row .bp-sel {
  padding-left: 8px;
}
.bp-sel input {
  width: 18px;
  height: 18px;
  min-height: 18px;
  margin: 0;
  accent-color: #6a84d0;
  cursor: pointer;
}
.bp-sup.picked,
.bp-pay li.picked {
  border-color: color-mix(in srgb, #6a84d0 55%, transparent);
  box-shadow: inset 3px 0 0 #6a84d0;
}
.bp-pay li .bp-sel {
  width: 26px;
  margin-right: -6px;
}
.bp-sel-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  margin: -4px 2px 10px !important;
  font-size: 12px;
}
.bp-sel-hint .bp-link,
.bp-tool-note .bp-link {
  margin: 0 0 0 6px;
}
.bp-group-sel {
  margin: 0 0 0 4px;
  font-size: 11px;
  letter-spacing: 0;
  text-transform: none;
  font-weight: 400;
}
.bp-calc {
  position: fixed;
  left: calc(264px + 24px);
  right: 24px;
  bottom: 18px;
  z-index: 40;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 24px;
  max-width: 1100px;
  margin: 0 auto;
  padding: 14px 18px;
  border: 1px solid color-mix(in srgb, #6a84d0 50%, transparent);
  border-radius: 18px;
  background: rgba(16, 25, 46, 0.96);
  backdrop-filter: blur(12px);
  box-shadow: 0 24px 50px -18px rgba(0, 0, 0, 0.85);
}
.bp-calc-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.bp-calc-head strong {
  font-size: 13px;
  font-weight: 600;
  color: #a9b8ea;
  white-space: nowrap;
}
.bp-calc dl {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 8px 26px;
  margin: 0;
}
.bp-calc dt {
  font-size: 11px;
  color: var(--muted);
}
.bp-calc dd {
  margin: 0;
  font-size: 1.15rem;
}
.bp-calc dd.down {
  color: var(--ok);
}
.bp-calc dd.up {
  color: var(--wait);
}
.bp-calc-enter-active,
.bp-calc-leave-active {
  transition:
    opacity 0.25s,
    transform 0.35s var(--ease);
}
.bp-calc-enter-from,
.bp-calc-leave-to {
  opacity: 0;
  transform: translateY(16px);
}

/* orçamento previsto */
.bp-plan {
  display: grid;
  gap: 10px;
  margin-top: 14px;
}
.bp-plan-hint {
  margin: 4px 0 0;
  font-size: 12px;
}
.bp-plan-row {
  display: grid;
  grid-template-columns: 1fr 140px auto;
  gap: 8px;
}
.bp-plan-add {
  justify-self: start;
  padding: 7px 12px;
  font-size: 12px;
}

@media (max-width: 1000px) {
  .bp-kpis {
    grid-template-columns: 1fr 1fr;
  }
  .bp-grid {
    grid-template-columns: 1fr;
  }
}
@media (max-width: 900px) {
  /* no celular o painel não tem barra lateral; a barra fica acima da navegação inferior */
  .bp-calc {
    left: 10px;
    right: 10px;
    bottom: calc(92px + env(safe-area-inset-bottom));
    gap: 10px 16px;
    padding: 12px 14px;
  }
  .bp-calc dl {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px 10px;
    flex-basis: 100%;
    order: 3;
  }
  .bp-calc dt {
    font-size: 10px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bp-calc dd {
    font-size: 0.92rem;
  }
  .bp-calc > .b {
    padding: 8px 12px;
  }
  .bp-calc-head {
    flex: 1;
    justify-content: space-between;
  }
  .bp-calc > .b {
    order: 4;
    width: 100%;
    justify-content: center;
  }
  .bp.has-calc {
    padding-bottom: 230px;
  }
}
@media (max-width: 680px) {
  .bp-kpi strong {
    font-size: 1.25rem;
  }
  .bp-sup-head {
    grid-template-columns: 1fr auto;
    gap: 10px;
  }
  .bp-sup-prog {
    grid-column: 1 / -1;
    order: 3;
  }
  .bp-sup-next,
  .bp-chev {
    display: none;
  }
  .bp-sup-cols {
    grid-template-columns: 1fr;
    gap: 18px;
  }
  .bp-pay li {
    flex-wrap: wrap;
    gap: 8px 12px;
  }
  .bp-pay-main {
    flex-basis: calc(100% - 50px);
  }
  .bp-due {
    margin-left: 44px;
  }
  .bp-pay b {
    min-width: 0;
    margin-left: auto;
  }
  .bp-toolbar .segmented {
    width: 100%;
    overflow-x: auto;
  }
  .bp-toolbar .segmented button {
    flex: 1;
    justify-content: center;
    padding: 8px 6px;
    white-space: nowrap;
  }
  .section-head .segmented {
    width: 100%;
  }
  .section-head .segmented button {
    flex: 1;
    justify-content: center;
    padding: 8px 4px;
    font-size: 12px;
  }
}
</style>

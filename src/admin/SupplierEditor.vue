<script setup>
// Cadastro de fornecedor: dados, evolução dos valores (propostas e negociações) e parcelas.
// Fecha só pelo X, como os demais modais do painel.
import { computed, inject, ref } from 'vue';
import { X, Plus, Trash2, Wand2 } from 'lucide-vue-next';
import { saveSupplier } from '../api.js';
import { CATEGORIES, STATUS, brl, today, addMonths, parseMoney } from './budget.js';

const props = defineProps({ supplier: Object });
const emit = defineEmits(['close']);
const toast = inject('toast');

const num = parseMoney;
// valores editados como texto com vírgula (ex.: 12.500,00)
const asText = (v) => (v ? String(Number(v).toFixed(2)).replace('.', ',') : '');
const uid = () => Math.random().toString(36).slice(2, 9);

const s = props.supplier || {};
const form = ref({
  id: s.id,
  nome: s.nome || '',
  categoria: s.categoria || '',
  status: s.status || 'orcando',
  contato: s.contato || '',
  telefone: s.telefone || '',
  obs: s.obs || '',
  valores: (s.valores?.length ? s.valores : [{ valor: '', data: today(), nota: 'Primeiro orçamento' }]).map((v) => ({
    ...v,
    valor: asText(v.valor),
  })),
  parcelas: (s.parcelas || []).map((p) => ({ ...p, valor: asText(p.valor) })),
});

const current = computed(() => {
  const list = form.value.valores.filter((v) => num(v.valor) > 0);
  return list.length ? num(list[list.length - 1].valor) : 0;
});
const scheduled = computed(() => form.value.parcelas.reduce((n, p) => n + num(p.valor), 0));
const paid = computed(() => form.value.parcelas.reduce((n, p) => n + (p.pago ? num(p.valor) : 0), 0));
const diff = computed(() => Math.round((current.value - scheduled.value) * 100) / 100);

function addValue() {
  form.value.valores.push({ valor: '', data: today(), nota: '' });
}
function addInstallment() {
  const last = form.value.parcelas[form.value.parcelas.length - 1];
  form.value.parcelas.push({
    id: uid(),
    descricao: `Parcela ${form.value.parcelas.length + 1}`,
    valor: diff.value > 0 ? asText(diff.value) : '',
    vencimento: last?.vencimento ? addMonths(last.vencimento, 1) : today(),
    pago: false,
    pagoEm: '',
    forma: last?.forma || 'Pix',
  });
}
function togglePaid(p) {
  if (p.pago && !p.pagoEm) p.pagoEm = today();
}

// divide o que ainda não tem parcela em N vezes mensais
const split = ref({ open: false, n: 3, start: today(), sinal: '' });
function applySplit() {
  const n = Math.max(1, Math.min(48, Math.round(num(split.value.n))));
  let rest = diff.value;
  const sinal = Math.min(num(split.value.sinal), rest);
  const out = [];
  if (sinal > 0) {
    out.push({ id: uid(), descricao: 'Sinal', valor: sinal, vencimento: split.value.start, pago: false, pagoEm: '', forma: 'Pix' });
    rest -= sinal;
  }
  const base = Math.floor((rest / n) * 100) / 100;
  for (let i = 0; i < n; i++) {
    const valor = i === n - 1 ? Math.round((rest - base * (n - 1)) * 100) / 100 : base;
    out.push({
      id: uid(),
      descricao: `Parcela ${i + 1}/${n}`,
      valor,
      vencimento: addMonths(split.value.start, sinal > 0 ? i + 1 : i),
      pago: false,
      pagoEm: '',
      forma: 'Pix',
    });
  }
  form.value.parcelas.push(...out.map((p) => ({ ...p, valor: asText(p.valor) })));
  split.value.open = false;
}

const busy = ref(false);
const error = ref('');
async function save() {
  const f = form.value;
  error.value = '';
  if (!f.nome.trim()) return (error.value = 'Informe o nome do fornecedor.');
  if (f.parcelas.some((p) => num(p.valor) > 0 && !p.vencimento)) return (error.value = 'Toda parcela precisa de vencimento.');
  busy.value = true;
  try {
    await saveSupplier({
      ...f,
      valores: f.valores.map((v) => ({ ...v, valor: num(v.valor) })),
      parcelas: f.parcelas.map((p) => ({ ...p, valor: num(p.valor) })),
    });
    toast(f.id ? 'Fornecedor atualizado' : 'Fornecedor cadastrado');
    emit('close');
  } catch {
    error.value = 'Não foi possível salvar. Verifique a conexão.';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div class="adm adm-modal-backdrop">
      <div class="adm-modal se" role="dialog" aria-modal="true" aria-labelledby="se-title">
        <button class="b icon close" type="button" aria-label="Fechar" @click="emit('close')"><X :size="18" /></button>
        <p class="eyebrow">Orçamento</p>
        <h2 id="se-title">{{ form.id ? form.nome || 'Fornecedor' : 'Novo fornecedor' }}</h2>

        <form class="se-form" @submit.prevent="save">
          <div class="se-row">
            <label class="field">
              Fornecedor
              <input v-model="form.nome" required placeholder="Ex.: Buffet Sabor da Bahia" />
            </label>
            <label class="field">
              Categoria
              <input v-model="form.categoria" list="se-cats" placeholder="Escolha ou escreva" />
              <datalist id="se-cats"><option v-for="c in CATEGORIES" :key="c" :value="c" /></datalist>
            </label>
          </div>
          <div class="field">
            Situação
            <div class="segmented">
              <button v-for="(st, k) in STATUS" :key="k" type="button" :class="{ on: form.status === k }" @click="form.status = k">
                {{ st.label }}
              </button>
            </div>
          </div>
          <div class="se-row">
            <label class="field">
              Contato
              <input v-model="form.contato" placeholder="Nome de quem atende" />
            </label>
            <label class="field">
              Telefone / WhatsApp
              <input v-model="form.telefone" inputmode="tel" placeholder="(71) 9 0000-0000" />
            </label>
          </div>

          <!-- Evolução dos valores -->
          <fieldset class="se-block">
            <legend>Evolução do valor</legend>
            <p class="muted se-hint">Registre cada proposta, desconto ou acréscimo. O último é o valor atual.</p>
            <div v-for="(v, i) in form.valores" :key="i" class="se-line se-val">
              <span class="se-step">{{ i + 1 }}</span>
              <input v-model="v.valor" inputmode="decimal" placeholder="Valor (R$)" aria-label="Valor" />
              <input v-model="v.data" type="date" aria-label="Data" />
              <input v-model="v.nota" placeholder="Ex.: desconto à vista" aria-label="Observação" />
              <button v-if="form.valores.length > 1" class="b icon danger" type="button" title="Remover" @click="form.valores.splice(i, 1)">
                <Trash2 :size="14" />
              </button>
            </div>
            <button class="b se-add" type="button" @click="addValue"><Plus :size="14" /> Novo valor</button>
          </fieldset>

          <!-- Parcelas -->
          <fieldset class="se-block">
            <legend>Pagamentos</legend>
            <div class="se-totals">
              <span>Valor atual <b>{{ brl(current) }}</b></span>
              <span>Em parcelas <b>{{ brl(scheduled) }}</b></span>
              <span>Pago <b>{{ brl(paid) }}</b></span>
              <span v-if="diff > 0" class="warn">Sem parcela <b>{{ brl(diff) }}</b></span>
              <span v-else-if="diff < 0" class="warn">Parcelas passam do valor em <b>{{ brl(-diff) }}</b></span>
            </div>
            <div v-for="(p, i) in form.parcelas" :key="p.id" :class="['se-line se-inst', { paid: p.pago }]">
              <input v-model="p.descricao" placeholder="Descrição" aria-label="Descrição" />
              <input v-model="p.valor" inputmode="decimal" placeholder="Valor" aria-label="Valor da parcela" />
              <label class="se-mini">Vence<input v-model="p.vencimento" type="date" aria-label="Vencimento" /></label>
              <input v-model="p.forma" list="se-formas" placeholder="Forma" aria-label="Forma de pagamento" />
              <button class="b icon danger" type="button" title="Remover parcela" @click="form.parcelas.splice(i, 1)"><Trash2 :size="14" /></button>
              <div class="se-paidrow">
                <label class="se-paid"><input v-model="p.pago" type="checkbox" @change="togglePaid(p)" /> Pago</label>
                <label v-if="p.pago" class="se-mini">em<input v-model="p.pagoEm" type="date" aria-label="Pago em" /></label>
              </div>
            </div>
            <datalist id="se-formas">
              <option value="Pix" /><option value="Boleto" /><option value="Cartão de crédito" /><option value="Transferência" /><option value="Dinheiro" />
            </datalist>
            <div class="se-actions">
              <button class="b se-add" type="button" @click="addInstallment"><Plus :size="14" /> Parcela</button>
              <button v-if="diff > 0" class="b se-add" type="button" @click="split.open = !split.open"><Wand2 :size="14" /> Dividir o restante</button>
            </div>
            <div v-if="split.open" class="se-split">
              <label class="field">Sinal (opcional)<input v-model="split.sinal" inputmode="decimal" placeholder="0,00" /></label>
              <label class="field">Nº de parcelas<input v-model="split.n" inputmode="numeric" /></label>
              <label class="field">A partir de<input v-model="split.start" type="date" /></label>
              <button class="b gold" type="button" @click="applySplit">Gerar parcelas</button>
            </div>
          </fieldset>

          <label class="field">
            Observações
            <textarea v-model="form.obs" rows="2" placeholder="O que está incluso, cláusulas, prazos…"></textarea>
          </label>
          <p v-if="error" class="error" role="alert">{{ error }}</p>
          <button class="b primary" type="submit" :disabled="busy">{{ busy ? 'Salvando…' : 'Salvar' }}</button>
        </form>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.se {
  width: min(780px, 100%);
}
.se-form {
  display: grid;
  gap: 14px;
  margin-top: 14px;
}
.se-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.se .field {
  display: grid;
  gap: 6px;
  font-size: 12px;
  color: var(--soft);
}
.se-block {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 14px;
}
.se-block legend {
  padding: 0 6px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--gold);
}
.se-hint {
  margin: -2px 0 2px;
  font-size: 12px;
}
.se-line {
  display: grid;
  gap: 8px;
  align-items: center;
}
.se-val {
  grid-template-columns: 26px minmax(0, 0.8fr) minmax(0, 1fr) minmax(0, 1.6fr) auto;
}
.se-step {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: rgba(217, 191, 143, 0.14);
  color: var(--gold);
  font-size: 11px;
}
.se input,
.se textarea {
  width: 100%;
  min-width: 0;
}
.se-inst {
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.8fr) minmax(0, 1.2fr) minmax(0, 0.9fr) auto;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: 12px;
}
.se-paidrow {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 30px;
}
.se-paidrow .se-mini input {
  width: 160px;
}
.se-inst.paid {
  background: rgba(184, 137, 58, 0.1);
}
.se-mini {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--muted);
}
.se-mini input {
  min-width: 0;
}
.se-paid {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--soft);
  white-space: nowrap;
}
.se-paid input {
  width: 16px;
  min-height: 16px;
  accent-color: #b8893a;
}
.se-totals {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  font-size: 12px;
  color: var(--muted);
}
.se-totals b {
  color: var(--text);
  font-weight: 500;
}
.se-totals .warn,
.se-totals .warn b {
  color: var(--wait);
}
.se-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.se-add {
  justify-self: start;
  padding: 7px 12px;
  font-size: 12px;
}
.se-split {
  display: grid;
  grid-template-columns: repeat(3, 1fr) auto;
  gap: 10px;
  align-items: end;
  padding: 12px;
  border-radius: 12px;
  background: rgba(0, 0, 0, 0.2);
}
@media (max-width: 720px) {
  .se-row,
  .se-split {
    grid-template-columns: 1fr;
  }
  .se-val {
    grid-template-columns: 24px 1fr 1fr auto;
  }
  .se-val input:nth-of-type(3) {
    grid-column: 2 / -1;
  }
  .se-inst {
    grid-template-columns: 1fr 1fr;
  }
  .se-inst > input:first-child {
    grid-column: 1 / -1;
  }
  .se-inst > .b.icon {
    justify-self: end;
  }
}
</style>

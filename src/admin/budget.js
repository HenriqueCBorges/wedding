// Cálculos do orçamento (fornecedores, valores negociados e parcelas).
// Datas são texto 'AAAA-MM-DD' (dia de calendário), comparadas como texto.

export const CATEGORIES = [
  'Espaço / cerimonial',
  'Buffet',
  'Bebidas',
  'Decoração e flores',
  'Fotografia',
  'Filmagem',
  'Música / DJ',
  'Banda',
  'Assessoria',
  'Celebrante',
  'Vestido da noiva',
  'Traje do noivo',
  'Beleza (cabelo e maquiagem)',
  'Bolo e doces',
  'Convites e papelaria',
  'Alianças',
  'Lembrancinhas',
  'Lua de mel',
  'Outros',
];

export const STATUS = {
  orcando: { label: 'Em orçamento', tone: 'wait' },
  contratado: { label: 'Contratado', tone: 'ok' },
  descartado: { label: 'Descartado', tone: 'muted' },
};

export const WEDDING_DAY = '2027-08-22';

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export function addDays(dayStr, n) {
  const d = new Date(`${dayStr}T12:00:00`);
  d.setDate(d.getDate() + n);
  return ymd(d);
}
export function addMonths(dayStr, n) {
  const [y, m, d] = dayStr.split('-').map(Number);
  const last = new Date(y, m - 1 + n + 1, 0).getDate();
  return ymd(new Date(y, m - 1 + n, Math.min(d, last), 12));
}

export const brl = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 2 });
// versão curta para eixos: R$ 12 mil
export function brlShort(v) {
  const n = Number(v || 0);
  if (n >= 1000) return `R$ ${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: n >= 10000 ? 0 : 1 })} mil`;
  return `R$ ${Math.round(n)}`;
}
export const fmtDay = (s, opts = { day: '2-digit', month: 'short' }) =>
  s ? new Date(`${s}T12:00:00`).toLocaleDateString('pt-BR', opts).replace('.', '') : '';
export const monthLabel = (key) => {
  const [y, m] = key.split('-').map(Number);
  const name = new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  return `${name}/${String(y).slice(2)}`;
};

/* ---------- por fornecedor ---------- */
export const currentValue = (s) => (s.valores?.length ? Number(s.valores[s.valores.length - 1].valor) || 0 : 0);
export const firstValue = (s) => (s.valores?.length ? Number(s.valores[0].valor) || 0 : 0);
export const paidOf = (s) => (s.parcelas || []).reduce((n, p) => n + (p.pago ? Number(p.valor) || 0 : 0), 0);
export const scheduledOf = (s) => (s.parcelas || []).reduce((n, p) => n + (Number(p.valor) || 0), 0);
export const remainingOf = (s) => Math.max(0, currentValue(s) - paidOf(s));
// parte do valor que ainda não virou parcela (ex.: "restante na semana do evento")
export const unscheduledOf = (s) => Math.max(0, Math.round((currentValue(s) - scheduledOf(s)) * 100) / 100);
export const nextInstallment = (s) =>
  (s.parcelas || []).filter((p) => !p.pago && p.vencimento).sort((a, b) => a.vencimento.localeCompare(b.vencimento))[0] ||
  null;
// variação entre o primeiro valor proposto e o atual
export function negotiation(s) {
  const a = firstValue(s);
  const b = currentValue(s);
  if (!a || (s.valores || []).length < 2) return null;
  return { from: a, to: b, diff: b - a, pct: (b - a) / a };
}

/* ---------- visão geral ---------- */
export function summarize(suppliers, budget = {}) {
  const t = today();
  const active = suppliers.filter((s) => s.status === 'contratado');
  const contracted = active.reduce((n, s) => n + currentValue(s), 0);
  const paid = active.reduce((n, s) => n + paidOf(s), 0);
  const remaining = active.reduce((n, s) => n + remainingOf(s), 0);
  const quoting = suppliers.filter((s) => s.status === 'orcando');
  const quotingValue = quoting.reduce((n, s) => n + currentValue(s), 0);
  const savings = active.reduce((n, s) => {
    const g = negotiation(s);
    return n + (g && g.diff < 0 ? -g.diff : 0);
  }, 0);
  const all = installments(active);
  const overdue = all.filter((p) => !p.pago && p.vencimento && p.vencimento < t);
  const soon = all.filter((p) => !p.pago && p.vencimento && p.vencimento >= t && p.vencimento <= addDays(t, 30));
  const unscheduled = active.reduce((n, s) => n + unscheduledOf(s), 0);
  const teto = Number(budget.teto) || 0;
  return {
    teto,
    contracted,
    paid,
    remaining,
    quoting: quoting.length,
    quotingValue,
    savings,
    overdue,
    overdueValue: overdue.reduce((n, p) => n + p.valor, 0),
    soon,
    soonValue: soon.reduce((n, p) => n + p.valor, 0),
    unscheduled,
    free: teto ? teto - contracted : 0,
  };
}

// todas as parcelas, com o fornecedor junto, em ordem de vencimento
export function installments(suppliers) {
  const out = [];
  for (const s of suppliers)
    for (const p of s.parcelas || []) out.push({ ...p, valor: Number(p.valor) || 0, supplier: s });
  return out.sort((a, b) => (a.vencimento || '9999').localeCompare(b.vencimento || '9999'));
}

// pagamentos por mês: o que foi pago (pela data do pagamento) e o que falta (pelo vencimento)
export function monthlySeries(suppliers) {
  const t = today();
  const thisMonth = t.slice(0, 7);
  const map = new Map();
  const bucket = (k) => {
    if (!map.has(k)) map.set(k, { key: k, pago: 0, aPagar: 0, atrasado: 0 });
    return map.get(k);
  };
  for (const p of installments(suppliers.filter((s) => s.status === 'contratado'))) {
    if (p.pago) bucket((p.pagoEm || p.vencimento || t).slice(0, 7)).pago += p.valor;
    else if (p.vencimento) {
      const late = p.vencimento < t;
      // atrasadas entram no mês atual: é quando precisam ser pagas
      const b = bucket(late ? thisMonth : p.vencimento.slice(0, 7));
      b.aPagar += p.valor;
      if (late) b.atrasado += p.valor;
    }
  }
  if (!map.size) return [];
  // preenche os meses vazios entre o primeiro e o último
  const keys = [...map.keys()].sort();
  const out = [];
  let [y, m] = keys[0].split('-').map(Number);
  const last = keys[keys.length - 1];
  for (let guard = 0; guard < 72; guard++) {
    const k = `${y}-${pad(m)}`;
    out.push(map.get(k) || { key: k, pago: 0, aPagar: 0, atrasado: 0 });
    if (k >= last) break;
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

// por categoria: previsto x contratado x pago
export function byCategory(suppliers, budget = {}) {
  const map = new Map();
  const row = (c) => {
    if (!map.has(c)) map.set(c, { categoria: c, previsto: 0, contratado: 0, pago: 0, fornecedores: 0 });
    return map.get(c);
  };
  for (const [c, v] of Object.entries(budget.previsto || {})) row(c).previsto = Number(v) || 0;
  for (const s of suppliers) {
    if (s.status !== 'contratado') continue;
    const r = row(s.categoria || 'Outros');
    r.contratado += currentValue(s);
    r.pago += paidOf(s);
    r.fornecedores++;
  }
  return [...map.values()].sort((a, b) => Math.max(b.contratado, b.previsto) - Math.max(a.contratado, a.previsto));
}

export function suppliersCsv(suppliers) {
  const rows = [['Fornecedor', 'Categoria', 'Situação', 'Primeiro valor', 'Valor atual', 'Pago', 'Falta pagar', 'Próximo vencimento', 'Contato', 'Telefone']];
  for (const s of suppliers) {
    const n = nextInstallment(s);
    rows.push([
      s.nome,
      s.categoria,
      STATUS[s.status]?.label || '',
      firstValue(s),
      currentValue(s),
      paidOf(s),
      remainingOf(s),
      n ? `${fmtDay(n.vencimento, { day: '2-digit', month: '2-digit', year: 'numeric' })} (${n.valor})` : '',
      s.contato || '',
      s.telefone || '',
    ]);
  }
  rows.push([]);
  rows.push(['Parcelas']);
  rows.push(['Fornecedor', 'Descrição', 'Valor', 'Vencimento', 'Pago', 'Pago em', 'Forma']);
  for (const p of installments(suppliers))
    rows.push([p.supplier.nome, p.descricao, p.valor, p.vencimento, p.pago ? 'Sim' : 'Não', p.pagoEm || '', p.forma || '']);
  const cell = (c) => (typeof c === 'number' ? String(c).replace('.', ',') : `"${String(c ?? '').replace(/"/g, '""')}"`);
  return '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}

// lê valores digitados: "12.500,00", "12500,5", "2500.50" ou "12.500"
export function parseMoney(v) {
  const s = String(v ?? '').replace(/[^\d.,-]/g, '');
  if (!s) return 0;
  let n;
  if (s.includes(',')) n = Number(s.replace(/\./g, '').replace(',', '.'));
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) n = Number(s.replace(/\./g, ''));
  else n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

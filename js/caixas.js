// ======================================
// Caixas emprestadas aos clientes (puro: sem tela e sem Firebase)
// Tudo aqui é testado em testes/caixas.test.js
//
// Onde fica cada coisa:
//   meta/app.caixas = { tipos: [{ id, cabe, total, totalEm, aluguelDia, removido?, criadoEm }], avisoDias }
//   venda.retiradas[].cargas = [{ tipoId, cabe, aluguelDia, produtoId, produto, caixas, quantidade }]
//        (a granel: tipoId null e sem caixas)            venda.aluguelPago = aluguel já recebido
//   cliente.devolucoes = [{ id, data, itens: [{ tipoId, caixas, quebradas }], recebido?, obs?, criadoEm }]
//
// Regras:
//  • O aluguel é por caixa e por dia, do dia em que a caixa sai até o dia em que volta.
//  • Fica separado do valor das mudas: tem o seu próprio "recebido".
//  • A devolução é do cliente (não de uma venda): as caixas que voltam dão baixa nas mais
//    antigas daquele tipo, mesmo que tenham saído em vendas diferentes.
//  • "Quantas tenho" de cada tipo baixa sozinho com as caixas que voltam quebradas.
// ======================================

import { arred, dinheiro, numero, plural, paraNumero, paraInteiro, comparar, ehDataISO, dataBR, diasEntre, primeiroNome } from "./util.js";
import { retiradasDaVenda, itensDaVenda, chaveItem } from "./regras.js";

export const AVISO_PADRAO = 30;
const MAX_CABE = 10000;
const MAX_CAIXAS = 1000000;

const inteiroOuNaN = v => (Number.isInteger(Number(v)) ? Number(v) : NaN);

// "a", "a e b", "a, b e c"
export function juntarComE(partes) {
    const p = partes.filter(Boolean);
    if (p.length <= 1) return p[0] || "";
    return `${p.slice(0, -1).join(", ")} e ${p[p.length - 1]}`;
}

// ---------- tipos de caixa ----------

export function configCaixas(meta) {
    const bruto = meta && typeof meta === "object" ? meta.caixas : null;
    const tipos = (Array.isArray(bruto?.tipos) ? bruto.tipos : [])
        .filter(t => t && typeof t === "object" && typeof t.id === "string" && t.id)
        .map(t => ({
            id: t.id,
            cabe: Math.round(Number(t.cabe) || 0),
            total: Math.max(0, Math.round(Number(t.total) || 0)),
            totalEm: Number(t.totalEm) > 0 ? Number(t.totalEm) : 0,
            aluguelDia: arred(Math.max(0, Number(t.aluguelDia) || 0)),
            removido: t.removido === true,
            criadoEm: Number(t.criadoEm) > 0 ? Number(t.criadoEm) : 0
        }))
        .filter(t => t.cabe > 0);
    const aviso = Number(bruto?.avisoDias);
    return { tipos, avisoDias: Number.isInteger(aviso) && aviso >= 1 ? aviso : AVISO_PADRAO };
}

// os que estão em uso, da caixa maior para a menor
export const tiposAtivos = cfg => (cfg?.tipos || []).filter(t => !t.removido).sort((a, b) => b.cabe - a.cabe || comparar(a.id, b.id));
export const usaCaixas = cfg => tiposAtivos(cfg).length > 0;
export const tipoPorId = (cfg, id) => (cfg?.tipos || []).find(t => t.id === id) || null;
export const nomeTipo = t => `Caixa de ${numero(t?.cabe)}`;

// ---------- o que foi em cada caminhão ----------

export const ehCarregadaEmCaixa = c => !!c?.tipoId && Number(c.caixas) > 0;

export function cargasDaRetirada(r) {
    return Array.isArray(r?.cargas)
        ? r.cargas.filter(c => c && typeof c === "object" && Number.isInteger(Number(c.quantidade)) && Number(c.quantidade) > 0)
        : [];
}

export const caixasDasCargas = cargas => cargas.reduce((s, c) => s + (ehCarregadaEmCaixa(c) ? Number(c.caixas) : 0), 0);

// "40 caixas de 54" ou "a granel"
export function descricaoCarga(c) {
    return ehCarregadaEmCaixa(c) ? `${plural(Number(c.caixas), "caixa", "caixas")} de ${numero(c.cabe)}` : "a granel";
}

// "40 cx de 54, 50 cx de 45 e 500 a granel" (as caixas somadas por tamanho)
export function descricaoCargas(cargas, { abreviar = true } = {}) {
    const porCabe = new Map();
    let granel = 0;
    cargas.forEach(c => {
        if (ehCarregadaEmCaixa(c)) porCabe.set(Number(c.cabe), (porCabe.get(Number(c.cabe)) || 0) + Number(c.caixas));
        else granel += Number(c.quantidade) || 0;
    });
    const partes = [...porCabe.entries()].sort((a, b) => b[0] - a[0])
        .map(([cabe, n]) => abreviar ? `${numero(n)} cx de ${numero(cabe)}` : `${plural(n, "caixa", "caixas")} de ${numero(cabe)}`);
    if (granel > 0) partes.push(`${numero(granel)} a granel`);
    return juntarComE(partes);
}

// as mudas de cada variedade somadas, na ordem em que apareceram
export function itensDasCargas(cargas) {
    const m = new Map();
    cargas.forEach(c => {
        const q = Number(c.quantidade) || 0;
        if (q <= 0) return;
        const k = chaveItem(c);
        const atual = m.get(k);
        if (atual) atual.quantidade += q;
        else m.set(k, { produtoId: c.produtoId ?? null, produto: c.produto, quantidade: q });
    });
    return [...m.values()];
}

// ---------- caixas que saíram (lotes) e as que voltaram ----------

// cada linha de caixas de cada retirada é um lote: { vendaId, retiradaId, data, tipoId, cabe, aluguelDia, caixas }
export function lotesDeVendas(vendas) {
    const lotes = [];
    vendas.forEach(v => {
        if (!v || v.removido) return;
        retiradasDaVenda(v).forEach(r => {
            if (!ehDataISO(r.data)) return;
            cargasDaRetirada(r).forEach((c, ordem) => {
                if (!ehCarregadaEmCaixa(c)) return;
                lotes.push({
                    vendaId: v.id, retiradaId: r.id, data: r.data, criadoEm: Number(r.criadoEm) || 0, ordem,
                    tipoId: c.tipoId, cabe: Number(c.cabe) || 0,
                    aluguelDia: arred(Math.max(0, Number(c.aluguelDia) || 0)),
                    caixas: Math.round(Number(c.caixas))
                });
            });
        });
    });
    return lotes.sort((a, b) => comparar(a.data, b.data) || a.criadoEm - b.criadoEm || comparar(a.vendaId, b.vendaId) || a.ordem - b.ordem);
}

// Aluguel só de caixas (sem mudas), guardado no cliente:
//   cliente.alugueis = [{ id, data, itens: [{ tipoId, cabe, aluguelDia, caixas }], obs?, criadoEm }]
//   cliente.alugueisPagos = { [id do aluguel]: valor recebido }
export function alugueisDoCliente(cliente) {
    return (Array.isArray(cliente?.alugueis) ? cliente.alugueis : [])
        .filter(a => a && typeof a === "object" && typeof a.id === "string" && a.id && ehDataISO(a.data) && Array.isArray(a.itens))
        .map(a => ({
            ...a,
            itens: a.itens.filter(i => i && typeof i.tipoId === "string" && Number.isInteger(Number(i.caixas)) && Number(i.caixas) > 0)
        }))
        .filter(a => a.itens.length)
        .sort((a, b) => comparar(a.data, b.data) || (Number(a.criadoEm) || 0) - (Number(b.criadoEm) || 0));
}

// cada tamanho de caixa de cada aluguel é um lote, como as linhas de caixas das retiradas
export function lotesDeAlugueis(cliente) {
    const lotes = [];
    alugueisDoCliente(cliente).forEach(a => a.itens.forEach((i, ordem) => lotes.push({
        vendaId: null, aluguelId: a.id, retiradaId: null, data: a.data, criadoEm: Number(a.criadoEm) || 0, ordem,
        tipoId: i.tipoId, cabe: Number(i.cabe) || 0,
        aluguelDia: arred(Math.max(0, Number(i.aluguelDia) || 0)),
        caixas: Math.round(Number(i.caixas))
    })));
    return lotes;
}

// a ordem das caixas que saíram (as mais velhas primeiro), venham de venda ou de aluguel
export function ordenarLotes(lotes) {
    const de = l => l.vendaId || l.aluguelId || "";
    return lotes.slice().sort((a, b) => comparar(a.data, b.data) || a.criadoEm - b.criadoEm || comparar(de(a), de(b)) || a.ordem - b.ordem);
}

export const pagoDoAluguel = (cliente, id) => {
    const m = cliente?.alugueisPagos;
    return arred(Math.max(0, Number(m && typeof m === "object" ? m[id] : 0) || 0));
};

// "100 caixas de 54" ou "130 caixas (100 de 54 e 30 de 45)"
export function descricaoCaixas(itens) {
    const porCabe = new Map();
    (itens || []).forEach(i => porCabe.set(Number(i.cabe) || 0, (porCabe.get(Number(i.cabe) || 0) || 0) + (Number(i.caixas) || 0)));
    const total = [...porCabe.values()].reduce((s, n) => s + n, 0);
    const base = plural(total, "caixa", "caixas");
    if (porCabe.size > 1) return `${base} (${descricaoPorCabe(porCabe)})`;
    const cabe = [...porCabe.keys()][0];
    return cabe ? `${base} de ${numero(cabe)}` : base;
}

export function devolucoesDoCliente(cliente) {
    return (Array.isArray(cliente?.devolucoes) ? cliente.devolucoes : [])
        .filter(d => d && typeof d === "object" && ehDataISO(d.data) && Array.isArray(d.itens))
        .map(d => ({
            ...d,
            itens: d.itens
                .filter(i => i && typeof i.tipoId === "string" && Number.isInteger(Number(i.caixas)) && Number(i.caixas) > 0)
                .map(i => {
                    const caixas = Number(i.caixas);
                    return { tipoId: i.tipoId, caixas, quebradas: Math.max(0, Math.min(caixas, Math.round(Number(i.quebradas) || 0))) };
                })
        }))
        .filter(d => d.itens.length)
        .sort((a, b) => comparar(a.data, b.data) || (Number(a.criadoEm) || 0) - (Number(b.criadoEm) || 0));
}

// As caixas que voltam dão baixa nas mais antigas daquele tipo.
// Devolve as porções: { lote, caixas, devolvidaEm (data ou null = ainda com o cliente), devolucaoId }
// e "sobra": caixas devolvidas a mais do que o cliente tinha (dois aparelhos ao mesmo tempo).
export function alocarDevolucoes(lotes, devolucoes) {
    const filas = new Map();
    lotes.forEach(l => {
        if (!filas.has(l.tipoId)) filas.set(l.tipoId, []);
        filas.get(l.tipoId).push({ lote: l, resta: l.caixas });
    });
    const porcoes = [];
    let sobra = 0;
    devolucoes.forEach(d => d.itens.forEach(it => {
        let q = it.caixas;
        for (const a of filas.get(it.tipoId) || []) {
            if (q <= 0) break;
            if (a.resta <= 0) continue;
            const n = Math.min(a.resta, q);
            a.resta -= n;
            q -= n;
            porcoes.push({ lote: a.lote, caixas: n, devolvidaEm: d.data, devolucaoId: d.id });
        }
        sobra += q;
    }));
    filas.forEach(fila => fila.forEach(a => {
        if (a.resta > 0) porcoes.push({ lote: a.lote, caixas: a.resta, devolvidaEm: null, devolucaoId: null });
    }));
    return { porcoes, sobra };
}

// diárias: da saída até a volta (ou até hoje), 1 a cada dia que vira.
// Voltou no mesmo dia em que saiu: conta 1 diária. Ainda com o cliente: as que saíram hoje começam a contar amanhã.
export function diasDaPorcao(p, hoje) {
    const d = diasEntre(p.lote.data, p.devolvidaEm || hoje);
    if (!Number.isFinite(d)) return 0;
    if (p.devolvidaEm && d === 0) return 1;
    return Math.max(0, d);
}

// a caixa voltou no mesmo dia em que saiu (conta 1 diária)
export const voltouNoMesmoDia = linha => !!linha?.volta && linha.volta === linha.saida;

export const aluguelDaPorcao = (p, hoje) => arred(p.caixas * diasDaPorcao(p, hoje) * p.lote.aluguelDia);

// { cabe: caixas } → "50 de 54 e 30 de 45"
export function descricaoPorCabe(porCabe) {
    return juntarComE([...porCabe.entries()].filter(([, n]) => n > 0).sort((a, b) => b[0] - a[0]).map(([cabe, n]) => `${numero(n)} de ${numero(cabe)}`));
}

function somarPorCabe(porcoes) {
    const m = new Map();
    porcoes.forEach(p => m.set(p.lote.cabe, (m.get(p.lote.cabe) || 0) + p.caixas));
    return m;
}

// porções juntadas por saída e volta, para mostrar numa tabela (da saída mais antiga para a mais nova)
export function linhasDeAluguel(porcoes) {
    const grupos = new Map();
    porcoes.forEach(p => {
        const k = `${p.lote.data}|${p.devolvidaEm || ""}`;
        if (!grupos.has(k)) grupos.set(k, { saida: p.lote.data, volta: p.devolvidaEm || null, porcoes: [] });
        grupos.get(k).porcoes.push(p);
    });
    return [...grupos.values()].map(g => ({
        saida: g.saida,
        volta: g.volta,
        caixas: g.porcoes.reduce((s, p) => s + p.caixas, 0),
        porCabe: somarPorCabe(g.porcoes),
        dias: g.porcoes[0].dias,
        valor: arred(g.porcoes.reduce((s, p) => s + p.valor, 0))
    })).sort((a, b) => comparar(a.saida, b.saida) || (a.volta ? (b.volta ? comparar(a.volta, b.volta) : -1) : (b.volta ? 1 : 0)));
}

// Tudo sobre as caixas de um cliente (vendas: todas; o filtro do cliente é feito aqui).
export function situacaoCaixasCliente(vendas, cliente, hoje) {
    const doCliente = vendas.filter(v => v && !v.removido && v.clienteId === cliente?.id);
    const lotes = ordenarLotes([...lotesDeVendas(doCliente), ...lotesDeAlugueis(cliente)]);
    const { porcoes, sobra } = alocarDevolucoes(lotes, devolucoesDoCliente(cliente));
    const detalhadas = porcoes.map(p => ({ ...p, dias: diasDaPorcao(p, hoje), valor: aluguelDaPorcao(p, hoje) }));
    const abertas = detalhadas.filter(p => !p.devolvidaEm);

    const porTipo = new Map();
    abertas.forEach(p => porTipo.set(p.lote.tipoId, (porTipo.get(p.lote.tipoId) || 0) + p.caixas));
    let maisAntiga = null;
    abertas.forEach(p => { if (!maisAntiga || p.lote.data < maisAntiga.data) maisAntiga = { data: p.lote.data, dias: p.dias }; });

    // a conta de cada venda e de cada aluguel só de caixas
    const porVenda = new Map();
    const porAluguel = new Map();
    detalhadas.forEach(p => {
        const mapa = p.lote.aluguelId ? porAluguel : porVenda;
        const chave = p.lote.aluguelId || p.lote.vendaId;
        let g = mapa.get(chave);
        if (!g) { g = { aluguel: 0, porDia: 0, comCliente: 0, porcoes: [] }; mapa.set(chave, g); }
        g.aluguel += p.valor;
        g.porcoes.push(p);
        if (!p.devolvidaEm) { g.porDia += p.caixas * p.lote.aluguelDia; g.comCliente += p.caixas; }
    });
    [porVenda, porAluguel].forEach(m => m.forEach(g => { g.aluguel = arred(g.aluguel); g.porDia = arred(g.porDia); }));

    // as que ainda estão com o cliente, juntadas pelo dia em que saíram
    const saidas = new Map();
    abertas.forEach(p => {
        if (!saidas.has(p.lote.data)) saidas.set(p.lote.data, []);
        saidas.get(p.lote.data).push(p);
    });

    return {
        comCliente: abertas.reduce((s, p) => s + p.caixas, 0),
        porTipo,
        porCabe: somarPorCabe(abertas),
        maisAntiga,
        aluguelAteHoje: arred(detalhadas.reduce((s, p) => s + p.valor, 0)),
        porDia: arred(abertas.reduce((s, p) => s + p.caixas * p.lote.aluguelDia, 0)),
        abertas: [...saidas.entries()].sort((a, b) => comparar(a[0], b[0])).map(([data, ps]) => ({
            data, dias: ps[0].dias, caixas: ps.reduce((s, p) => s + p.caixas, 0), porCabe: somarPorCabe(ps)
        })),
        porcoes: detalhadas,
        porVenda,
        porAluguel,
        alugueis: alugueisDoCliente(cliente),
        devolucoes: devolucoesDoCliente(cliente),
        teveCaixas: detalhadas.length > 0,
        sobra
    };
}

// o aluguel de uma venda: quanto deu até hoje, quanto já foi recebido e quanto falta
export function aluguelDaVenda(venda, sitCliente) {
    const g = sitCliente?.porVenda?.get(venda?.id);
    const aluguel = arred(g?.aluguel || 0);
    const pago = arred(Math.max(0, Number(venda?.aluguelPago) || 0));
    return {
        temCaixas: !!g,
        aluguel, pago,
        falta: Math.max(0, arred(aluguel - pago)),
        porDia: arred(g?.porDia || 0),
        comCliente: g?.comCliente || 0,
        linhas: g ? linhasDeAluguel(g.porcoes) : []
    };
}

// o mesmo, para um aluguel só de caixas (o recebido fica no cliente)
export function contaDoAluguel(aluguel, sitCliente, cliente) {
    const g = sitCliente?.porAluguel?.get(aluguel?.id);
    const valor = arred(g?.aluguel || 0);
    const pago = pagoDoAluguel(cliente, aluguel?.id);
    return {
        temCaixas: !!g,
        aluguel: valor, pago,
        falta: Math.max(0, arred(valor - pago)),
        porDia: arred(g?.porDia || 0),
        comCliente: g?.comCliente || 0,
        linhas: g ? linhasDeAluguel(g.porcoes) : []
    };
}

// o mesmo, somando todas as vendas e os aluguéis só de caixas do cliente
export function aluguelDoCliente(vendas, cliente, sitCliente) {
    let aluguel = 0, pago = 0, falta = 0;
    const somar = a => { aluguel += a.aluguel; pago += a.pago; falta += a.falta; };
    vendas.filter(v => v && !v.removido && v.clienteId === cliente?.id).forEach(v => somar(aluguelDaVenda(v, sitCliente)));
    alugueisDoCliente(cliente).forEach(a => somar(contaDoAluguel(a, sitCliente, cliente)));
    return { aluguel: arred(aluguel), pago: arred(pago), falta: arred(falta), porDia: sitCliente?.porDia || 0 };
}

// o que está com aluguel em aberto, para repartir um recebimento (vendas e aluguéis só de caixas)
export function aluguelEmAbertoDoCliente(vendas, cliente, sitCliente) {
    const abertas = [];
    vendas.filter(v => v && !v.removido && v.clienteId === cliente?.id).forEach(v => {
        const falta = aluguelDaVenda(v, sitCliente).falta;
        if (falta > 0) abertas.push({ venda: v, falta });
    });
    alugueisDoCliente(cliente).forEach(a => {
        const falta = contaDoAluguel(a, sitCliente, cliente).falta;
        if (falta > 0) abertas.push({ aluguel: a, clienteId: cliente.id, falta });
    });
    return abertas;
}

// "Quantas tenho" de um tipo: o número que a pessoa informou, menos as que voltaram quebradas depois disso
export function quebradasPorTipo(cfg, clientes) {
    const desde = new Map((cfg?.tipos || []).map(t => [t.id, t.totalEm || 0]));
    const m = new Map();
    (clientes || []).forEach(c => devolucoesDoCliente(c).forEach(d => {
        d.itens.forEach(i => {
            if (!i.quebradas || !desde.has(i.tipoId)) return;
            if ((Number(d.criadoEm) || 0) <= desde.get(i.tipoId)) return;
            m.set(i.tipoId, (m.get(i.tipoId) || 0) + i.quebradas);
        });
    }));
    return m;
}

// Visão geral: quantas caixas há de cada tipo, quantas estão no viveiro, quem está com quantas e o aluguel.
export function estoqueCaixas(cfg, vendas, clientes, hoje) {
    const ativas = (vendas || []).filter(v => v && !v.removido);
    const vendasDe = new Map();
    ativas.forEach(v => {
        if (!vendasDe.has(v.clienteId)) vendasDe.set(v.clienteId, []);
        vendasDe.get(v.clienteId).push(v);
    });
    // clientes apagados de vez ainda podem estar com caixas: entram pelo nome que ficou na venda
    const lista = (clientes || []).slice();
    const conhecidos = new Set(lista.map(c => c.id));
    vendasDe.forEach((vs, id) => {
        if (!conhecidos.has(id) && lotesDeVendas(vs).length) lista.push({ id, nome: vs[0].clienteNome || "Cliente removido", devolucoes: [], semCadastro: true });
    });

    const fora = new Map();
    const comCaixas = [];
    let aluguelFalta = 0, porDia = 0;
    lista.forEach(c => {
        const vs = vendasDe.get(c.id) || [];
        if (!vs.length && !devolucoesDoCliente(c).length && !alugueisDoCliente(c).length) return;
        const sit = situacaoCaixasCliente(vs, c, hoje);
        if (!sit.teveCaixas) {
            const pagoSemCaixas = vs.some(v => Number(v.aluguelPago) > 0);
            if (!pagoSemCaixas) return;
        }
        sit.porTipo.forEach((n, t) => fora.set(t, (fora.get(t) || 0) + n));
        const alug = aluguelDoCliente(vs, c, sit);
        aluguelFalta += alug.falta;
        porDia += sit.porDia;
        if (sit.comCliente > 0 || alug.falta > 0) comCaixas.push({ cliente: c, sit, aluguel: alug });
    });

    const quebradas = quebradasPorTipo(cfg, clientes);
    const tipos = tiposAtivos(cfg).map(t => {
        const total = Math.max(0, t.total - (quebradas.get(t.id) || 0));
        const f = fora.get(t.id) || 0;
        return { tipo: t, nome: nomeTipo(t), total, fora: f, noViveiro: total - f };
    });
    const totalForaAtivos = tipos.reduce((s, t) => s + t.fora, 0);
    comCaixas.sort((a, b) =>
        (b.sit.maisAntiga?.dias ?? -1) - (a.sit.maisAntiga?.dias ?? -1) ||
        b.sit.comCliente - a.sit.comCliente ||
        comparar(a.cliente.nome || "", b.cliente.nome || ""));
    return {
        tipos,
        total: tipos.reduce((s, t) => s + t.total, 0),
        fora: [...fora.values()].reduce((s, n) => s + n, 0),
        noViveiro: tipos.reduce((s, t) => s + t.total, 0) - totalForaAtivos,
        foraPorTipo: fora,
        clientes: comCaixas,
        aluguelFalta: arred(aluguelFalta),
        porDia: arred(porDia)
    };
}

// clientes com caixas há mais dias do que o aviso
export function clientesAtrasados(estoque, avisoDias) {
    return estoque.clientes.filter(x => x.sit.comCliente > 0 && x.sit.maisAntiga && x.sit.maisAntiga.dias > avisoDias);
}

// ---------- conferências ----------

// Ajustes das caixas digitados → tipos prontos para gravar.
//   linhas: [{ id (vazio = tipo novo), cabe, total, aluguel }] (textos)   atuais: cfg.tipos
//   foraPorTipo: Map tipoId → caixas com clientes   totalAtual: Map tipoId → "quantas tenho" de agora
export function validarTipos(linhas, { atuais = [], foraPorTipo = new Map(), totalAtual = new Map(), aviso = "", agora = Date.now(), novoId = () => String(agora) } = {}) {
    const erros = linhas.map(() => ({}));
    const tipos = [];
    const vistos = new Map();
    linhas.forEach((l, i) => {
        const e = erros[i];
        const cabe = paraInteiro(l.cabe);
        if (!Number.isFinite(cabe) || cabe < 1 || cabe > MAX_CABE) e.cabe = "Informe quantas mudas cabem";
        else if (vistos.has(cabe)) e.cabe = `Já existe uma caixa de ${numero(cabe)}`;
        else vistos.set(cabe, i);

        const total = paraInteiro(l.total);
        const fora = l.id ? foraPorTipo.get(l.id) || 0 : 0;
        if (!Number.isFinite(total) || total < 0 || total > MAX_CAIXAS) e.total = "Informe quantas caixas você tem";
        else if (total < fora) e.total = `${plural(fora, "caixa está", "caixas estão")} com clientes`;

        const textoAluguel = String(l.aluguel ?? "").trim();
        const aluguel = textoAluguel === "" ? NaN : paraNumero(textoAluguel);
        if (!Number.isFinite(aluguel) || aluguel < 0) e.aluguel = "Informe o aluguel (pode ser 0)";

        if (Object.keys(e).length) return;
        const antigo = atuais.find(t => t.id === l.id);
        const mudouTotal = !antigo || total !== (totalAtual.has(l.id) ? totalAtual.get(l.id) : antigo.total);
        tipos.push({
            id: antigo ? antigo.id : novoId(),
            cabe,
            total: mudouTotal ? total : antigo.total,
            totalEm: mudouTotal ? agora : antigo.totalEm || 0,
            aluguelDia: arred(aluguel),
            criadoEm: antigo?.criadoEm || agora
        });
    });
    // os tipos tirados da lista continuam guardados (o histórico das vendas aponta para eles)
    let erroGeral = "";
    atuais.forEach(t => {
        if (linhas.some(l => l.id === t.id)) return;
        if (!t.removido && (foraPorTipo.get(t.id) || 0) > 0) {
            erroGeral = `Não dá para tirar a ${nomeTipo(t).toLowerCase()}: ${plural(foraPorTipo.get(t.id), "caixa ainda está", "caixas ainda estão")} com clientes.`;
        }
        tipos.push({ ...t, removido: true });
    });
    let erroAviso = "";
    const avisoDias = paraInteiro(aviso);
    if (!Number.isFinite(avisoDias) || avisoDias < 1 || avisoDias > 365) erroAviso = "Informe de 1 a 365 dias";
    const ok = erros.every(e => !Object.keys(e).length) && !erroAviso && !erroGeral;
    return {
        ok, erros, erroAviso, erroGeral,
        dados: ok ? { tipos: tipos.map(t => limparTipo(t)), avisoDias } : null
    };
}

function limparTipo(t) {
    const out = { id: t.id, cabe: t.cabe, total: t.total, totalEm: t.totalEm || 0, aluguelDia: t.aluguelDia, criadoEm: t.criadoEm || 0 };
    if (t.removido) out.removido = true;
    return out;
}

// Uma linha do caminhão: { forma: tipoId | "granel", chave da variedade, caixas, mudas }
//   tipos: os ativos   produtos: [{ chave, produtoId, produto, falta }] (falta sem contar esta linha)
//   noViveiro: Map tipoId → caixas no viveiro (sem contar esta linha)
export function validarCarga({ forma = "", chave = "", caixas = "", mudas = "" } = {}, { tipos = [], produtos = [], noViveiro = new Map(), soCaixas = false } = {}) {
    const erros = {};
    const tipo = forma && forma !== "granel" ? tipos.find(t => t.id === forma) : null;
    if (!forma || (forma === "granel" && soCaixas) || (forma !== "granel" && !tipo)) erros.forma = soCaixas ? "Escolha o tamanho da caixa" : "Escolha como as mudas foram";
    const produto = produtos.find(p => p.chave === chave) || (produtos.length === 1 ? produtos[0] : null);
    if (!produto) erros.produto = "Escolha a variedade";

    let nCaixas = 0;
    if (tipo) {
        nCaixas = paraInteiro(caixas);
        if (!Number.isFinite(nCaixas) || nCaixas < 1) { erros.caixas = "Informe quantas caixas"; nCaixas = 0; }
        else {
            const livres = noViveiro.has(tipo.id) ? noViveiro.get(tipo.id) : Infinity;
            if (nCaixas > livres) erros.caixas = livres <= 0 ? `Não há ${nomeTipo(tipo).toLowerCase()} no viveiro` : `Só há ${numero(livres)} no viveiro`;
        }
    }
    const textoMudas = String(mudas ?? "").trim();
    let nMudas = textoMudas === "" && tipo && nCaixas > 0 ? nCaixas * tipo.cabe : paraInteiro(textoMudas);
    if (!Number.isFinite(nMudas) || nMudas < 1) { erros.mudas = "Informe quantas mudas"; nMudas = 0; }
    else if (tipo && nCaixas > 0 && nMudas > nCaixas * tipo.cabe) erros.mudas = `${plural(nCaixas, "caixa leva", "caixas levam")} no máximo ${numero(nCaixas * tipo.cabe)}`;
    else if (produto && nMudas > produto.falta) erros.mudas = produto.falta <= 0 ? "Já saiu tudo desta variedade" : `Faltam só ${numero(produto.falta)}`;

    const ok = !Object.keys(erros).length;
    let carga = null;
    if (ok) {
        carga = tipo
            ? { tipoId: tipo.id, cabe: tipo.cabe, aluguelDia: tipo.aluguelDia, produtoId: produto.produtoId ?? null, produto: produto.produto, caixas: nCaixas, quantidade: nMudas }
            : { tipoId: null, produtoId: produto.produtoId ?? null, produto: produto.produto, quantidade: nMudas };
    }
    return { ok, erros, carga, mudasSugeridas: tipo && nCaixas > 0 ? nCaixas * tipo.cabe : null };
}

// Devolução digitada → itens prontos + quanto de aluguel deu nas caixas que voltaram.
//   quantidades / quebradas: { [tipoId]: "texto" }   sit: situacaoCaixasCliente de antes
export function validarDevolucao({ quantidades = {}, quebradas = {}, data = "", obs = "" } = {}, { vendas = [], cliente = null, sit = null, hoje = "", id = "nova", agora = Date.now() } = {}) {
    const erros = { tipos: {}, quebradas: {}, data: "", geral: "" };
    const itens = [];
    const antes = sit || situacaoCaixasCliente(vendas, cliente, hoje);
    antes.porTipo.forEach((comCliente, tipoId) => {
        const texto = String(quantidades[tipoId] ?? "").trim();
        const q = texto === "" ? 0 : paraInteiro(texto);
        if (!Number.isFinite(q) || q < 0) { erros.tipos[tipoId] = "Informe um número inteiro"; return; }
        if (q > comCliente) { erros.tipos[tipoId] = `Estão com o cliente só ${numero(comCliente)}`; return; }
        const textoQ = String(quebradas[tipoId] ?? "").trim();
        const qb = textoQ === "" ? 0 : paraInteiro(textoQ);
        if (!Number.isFinite(qb) || qb < 0) { erros.quebradas[tipoId] = "Informe um número inteiro"; return; }
        if (qb > q) { erros.quebradas[tipoId] = q === 0 ? "Nenhuma voltou deste tamanho" : "Mais do que as que voltaram"; return; }
        if (q > 0) itens.push({ tipoId, caixas: q, quebradas: qb });
    });
    const temErroTipo = Object.keys(erros.tipos).length || Object.keys(erros.quebradas).length;
    if (!itens.length && !temErroTipo) erros.geral = antes.comCliente > 0 ? "Informe quantas caixas voltaram" : "Este cliente não está com caixas";
    if (!ehDataISO(data)) erros.data = "Informe a data da devolução";
    else if (hoje && data > hoje) erros.data = "A data não pode ser depois de hoje";

    const obsLimpa = String(obs ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
    const devolucao = { id, data, itens, criadoEm: agora, ...(obsLimpa ? { obs: obsLimpa } : {}) };
    const ok = !!itens.length && !temErroTipo && !erros.data;

    // simula a devolução para saber o aluguel das caixas que voltam e como fica depois
    let fechadas = [], depois = antes;
    if (itens.length && ehDataISO(data)) {
        const clienteDepois = { ...(cliente || {}), devolucoes: [...(cliente?.devolucoes || []), devolucao] };
        depois = situacaoCaixasCliente(vendas, clienteDepois, hoje || data);
        fechadas = depois.porcoes.filter(p => p.devolucaoId === id);
    }
    const porVenda = new Map();
    const porAluguel = new Map();
    fechadas.forEach(p => {
        const m = p.lote.aluguelId ? porAluguel : porVenda;
        const k = p.lote.aluguelId || p.lote.vendaId;
        m.set(k, arred((m.get(k) || 0) + p.valor));
    });
    return {
        ok, erros, devolucao, antes, depois,
        linhas: linhasDeAluguel(fechadas),
        aluguel: arred(fechadas.reduce((s, p) => s + p.valor, 0)),
        aluguelPorVenda: porVenda,
        aluguelPorAluguel: porAluguel
    };
}

// valor do aluguel recebido agora (não passa do que falta)
export function validarRecebimentoAluguel(texto, falta) {
    if (!(falta > 0)) return { erro: "Não há aluguel em aberto" };
    const valor = paraNumero(texto);
    if (!Number.isFinite(valor) || valor <= 0) return { erro: "Informe um valor maior que zero" };
    if (arred(valor) > arred(falta)) return { erro: `Maior que o aluguel em aberto (${dinheiro(falta)})` };
    return { valor: arred(valor), quitou: arred(valor) >= arred(falta) };
}

// reparte um recebimento entre o que tem aluguel em aberto, do mais antigo para o mais novo
//   abertas: [{ venda, falta }] e [{ aluguel, clienteId, falta }]
//   partes: [{ vendaId, valor }] e [{ aluguelId, clienteId, valor }]
export function repartirRecebimento(valor, abertas) {
    let resta = arred(valor);
    const partes = [];
    const dataDe = x => (x.venda || x.aluguel)?.data || "";
    const criadoDe = x => Number((x.venda || x.aluguel)?.criadoEm) || 0;
    abertas.slice().sort((a, b) => comparar(dataDe(a), dataDe(b)) || criadoDe(a) - criadoDe(b))
        .forEach(x => {
            if (resta <= 0 || x.falta <= 0) return;
            const parte = arred(Math.min(resta, x.falta));
            partes.push(x.venda ? { vendaId: x.venda.id, valor: parte } : { aluguelId: x.aluguel.id, clienteId: x.clienteId, valor: parte });
            resta = arred(resta - parte);
        });
    return partes;
}

// Alugar caixas (sem mudas): quantas de cada tamanho, para qual cliente e quando.
//   quantidades: { tipoId: texto }   tipos: os tipos ativos   noViveiro: Map tipoId → caixas no viveiro
export function validarAluguelCaixas({ quantidades = {}, data = "", obs = "" } = {}, { cliente = null, tipos = [], noViveiro = new Map(), vendas = [], hoje = "", id = "novo", agora = Date.now() } = {}) {
    const erros = { cliente: "", tipos: {}, data: "", geral: "" };
    if (!cliente) erros.cliente = "Escolha o cliente";
    const itens = [];
    tipos.forEach(t => {
        const texto = String(quantidades[t.id] ?? "").trim();
        const q = texto === "" ? 0 : paraInteiro(texto);
        if (!Number.isFinite(q) || q < 0) { erros.tipos[t.id] = "Informe um número inteiro"; return; }
        const tem = noViveiro.get(t.id) ?? 0;
        if (q > tem) { erros.tipos[t.id] = tem > 0 ? `Só há ${numero(tem)} no viveiro` : "Nenhuma no viveiro"; return; }
        if (q > 0) itens.push({ tipoId: t.id, cabe: t.cabe, aluguelDia: arred(Math.max(0, Number(t.aluguelDia) || 0)), caixas: q });
    });
    const temErroTipo = Object.keys(erros.tipos).length > 0;
    if (!itens.length && !temErroTipo) erros.geral = "Informe quantas caixas vão";
    if (!ehDataISO(data)) erros.data = "Informe a data";
    else if (hoje && data > hoje) erros.data = "A data não pode ser depois de hoje";

    const obsLimpa = String(obs ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
    const aluguel = { id, data, itens, criadoEm: agora, ...(obsLimpa ? { obs: obsLimpa } : {}) };
    const ok = !erros.cliente && !!itens.length && !temErroTipo && !erros.data;
    const antes = cliente ? situacaoCaixasCliente(vendas, cliente, hoje) : null;
    const depois = cliente && itens.length && ehDataISO(data)
        ? situacaoCaixasCliente(vendas, { ...cliente, alugueis: [...(cliente.alugueis || []), aluguel] }, hoje || data)
        : antes;
    return {
        ok, erros, aluguel, antes, depois,
        caixas: itens.reduce((s, i) => s + i.caixas, 0),
        porDia: arred(itens.reduce((s, i) => s + i.caixas * i.aluguelDia, 0))
    };
}

// ---------- mensagem para pedir as caixas de volta ----------

export function mensagemPedirCaixas(cliente, sit, { viveiro = "", falta = 0 } = {}) {
    const nome = primeiroNome(cliente?.nome);
    const desde = sit?.maisAntiga ? `, as primeiras desde ${dataBR(sit.maisAntiga.data).slice(0, 5)}` : "";
    const de = viveiro ? ` do ${viveiro}` : " do viveiro";
    const aluguel = falta > 0 ? ` O aluguel até hoje está em ${dinheiro(falta)}.` : "";
    return `Olá${nome ? ", " + nome : ""}! Tudo bem? Estão com vocês ${plural(sit?.comCliente || 0, "caixa", "caixas")}${de}${desde}.${aluguel} Pode mandar as caixas de volta no próximo caminhão? Obrigado!`;
}

// ---------- comprovante e planilha ----------

// linhas do caminhão para o comprovante: uma por linha de carga (ou por variedade, se não houver cargas)
export function linhasDaRetirada(r, venda) {
    const nomes = new Map(itensDaVenda(venda).map(i => [chaveItem(i), i.produto]));
    const cargas = cargasDaRetirada(r);
    if (cargas.length) {
        return cargas.map(c => ({ produto: c.produto || nomes.get(chaveItem(c)) || "", comoFoi: descricaoCarga(c), quantidade: Number(c.quantidade) || 0, caixas: ehCarregadaEmCaixa(c) ? Number(c.caixas) : 0 }));
    }
    return (r?.itens || []).map(i => ({ produto: i.produto || nomes.get(chaveItem(i)) || "", comoFoi: "", quantidade: Number(i.quantidade) || 0, caixas: 0 }));
}


// ======================================
// Backup: montar o arquivo e conferir, item por item, o que vem de um arquivo
// (puro: testado em testes/backup.test.js). A mesma conferência serve para
// restaurar backup e para migrar os dados do formato antigo.
// ======================================

import { novoId, idValido, urlSegura, ehDataISO, arred, dataLocal, plural } from "./util.js";
import { normalizarViveiro } from "./comprovante.js";
import { configCaixas } from "./caixas.js";

export const VERSAO_BACKUP = 2;

const TIPOS_AJUSTE = ["entrada", "perda", "correcao"];

const corta = (valor, max) => String(valor ?? "").trim().slice(0, max);
const ehObjeto = v => v !== null && typeof v === "object" && !Array.isArray(v);

// ---------- montar ----------

function limpar(item) {
    const out = {};
    Object.keys(item).forEach(k => { if (item[k] !== undefined) out[k] = item[k]; });
    return out;
}

// caixas: o que está em meta/app.caixas (tipos de caixa e aviso)
export function montarBackup({ clientes = [], estoque = [], vendas = [], ajustes = [], viveiro = null, caixas = null }, agora = new Date()) {
    const dadosViveiro = normalizarViveiro(viveiro);
    const dadosCaixas = normalizarCaixas(caixas);
    return {
        app: "viveiro-cafe",
        versao: VERSAO_BACKUP,
        geradoEm: agora.toISOString(),
        ...(dadosViveiro.nome ? { viveiro: dadosViveiro } : {}),
        ...(dadosCaixas ? { caixas: dadosCaixas } : {}),
        clientes: clientes.map(limpar),
        estoque: estoque.map(limpar),
        vendas: vendas.map(limpar),
        ajustes: ajustes.map(limpar)
    };
}

export const nomeArquivoBackup = (agora = new Date()) => `backup-viveiro-cafe-${dataLocal(agora)}.json`;

// ---------- conferir ----------

// criadoEm: usado só para ordenar. Ids do formato antigo começam com Date.now() em base 36.
function criadoEmDe(item, id, indice, legado) {
    if (Number.isFinite(item?.criadoEm) && item.criadoEm > 0) return item.criadoEm;
    if (legado) {
        const t = parseInt(String(id).slice(0, 8), 36);
        if (Number.isFinite(t) && t > 1.4e12 && t < 4.1e12) return t;
    }
    return indice + 1;
}

// campos de lixeira comuns a todos os tipos
function camposLixeira(item, destino, { agora, renovarLixeira }) {
    if (item?.removido === true) {
        destino.removido = true;
        const quando = Number(item.removidoEm);
        destino.removidoEm = renovarLixeira || !(quando > 0) ? agora : quando;
    }
}

// tipos de caixa e aviso (null se não houver nenhum tipo)
function normalizarCaixas(bruto) {
    if (!ehObjeto(bruto)) return null;
    const cfg = configCaixas({ caixas: bruto });
    const tipos = cfg.tipos.filter(t => idValido(t.id)).map(t => {
        const out = { id: t.id, cabe: Math.min(t.cabe, 10000), total: t.total, totalEm: t.totalEm, aluguelDia: t.aluguelDia, criadoEm: t.criadoEm };
        if (t.removido) out.removido = true;
        return out;
    });
    return tipos.length ? { tipos, avisoDias: cfg.avisoDias } : null;
}

// o que foi em cada caminhão: caixas de cada tamanho e a granel
function normalizarCargas(lista, refProduto) {
    if (!Array.isArray(lista)) return [];
    const cargas = [];
    lista.forEach(c => {
        if (!ehObjeto(c)) return;
        const quantidade = Number(c.quantidade);
        if (!Number.isInteger(quantidade) || quantidade < 1) return;
        const item = { tipoId: null, produtoId: refProduto(c.produtoId), quantidade };
        const produto = corta(c.produto, 200);
        if (produto) item.produto = produto;
        if (c.tipoId !== null && c.tipoId !== undefined) {
            const caixas = Number(c.caixas);
            const cabe = Number(c.cabe);
            if (typeof c.tipoId !== "string" || !idValido(c.tipoId) || !Number.isInteger(caixas) || caixas < 1 || !Number.isInteger(cabe) || cabe < 1) return;
            item.tipoId = c.tipoId;
            item.cabe = cabe;
            item.aluguelDia = arred(Math.max(0, Number(c.aluguelDia) || 0));
            item.caixas = caixas;
        }
        cargas.push(item);
    });
    return cargas;
}

// caixas que voltaram de um cliente
// aluguéis só de caixas (sem mudas), guardados no cliente; devolve também o mapa id antigo → id novo
function normalizarAlugueis(lista, agora) {
    const mapa = new Map();
    if (!Array.isArray(lista)) return { alugueis: [], mapa };
    const ids = new Set();
    const saida = [];
    lista.forEach(a => {
        if (!ehObjeto(a) || !ehDataISO(a.data) || !Array.isArray(a.itens)) return;
        const itens = [];
        a.itens.forEach(i => {
            if (!ehObjeto(i) || typeof i.tipoId !== "string" || !idValido(i.tipoId)) return;
            const caixas = Number(i.caixas);
            const cabe = Number(i.cabe);
            const aluguelDia = Number(i.aluguelDia);
            if (!Number.isInteger(caixas) || caixas < 1 || !Number.isInteger(cabe) || cabe < 1) return;
            itens.push({ tipoId: i.tipoId, cabe, aluguelDia: Number.isFinite(aluguelDia) && aluguelDia > 0 ? arred(aluguelDia) : 0, caixas });
        });
        if (!itens.length) return;
        let id = typeof a.id === "string" && idValido(a.id) ? a.id : novoId();
        while (ids.has(id)) id = novoId();
        ids.add(id);
        if (typeof a.id === "string") mapa.set(a.id, id);
        const out = { id, data: a.data, itens, criadoEm: Number(a.criadoEm) > 0 ? Number(a.criadoEm) : agora };
        const obs = corta(a.obs, 120);
        if (obs) out.obs = obs;
        saida.push(out);
    });
    return { alugueis: saida, mapa };
}

// o aluguel recebido de cada aluguel só de caixas: { id do aluguel: valor }
function normalizarAlugueisPagos(m, mapa) {
    const out = {};
    if (!ehObjeto(m)) return out;
    Object.keys(m).forEach(k => {
        const id = mapa.get(k);
        const v = Number(m[k]);
        if (id && Number.isFinite(v) && v > 0) out[id] = arred((out[id] || 0) + v);
    });
    return out;
}

function normalizarDevolucoes(lista, agora, { clienteId = "", mapaAlugueis = new Map() } = {}) {
    if (!Array.isArray(lista)) return [];
    const ids = new Set();
    const saida = [];
    lista.forEach(d => {
        if (!ehObjeto(d) || !ehDataISO(d.data) || !Array.isArray(d.itens)) return;
        const itens = [];
        d.itens.forEach(i => {
            if (!ehObjeto(i) || typeof i.tipoId !== "string" || !idValido(i.tipoId)) return;
            const caixas = Number(i.caixas);
            if (!Number.isInteger(caixas) || caixas < 1) return;
            const quebradas = Number(i.quebradas);
            itens.push({ tipoId: i.tipoId, caixas, quebradas: Number.isInteger(quebradas) && quebradas > 0 ? Math.min(quebradas, caixas) : 0 });
        });
        if (!itens.length) return;
        let id = typeof d.id === "string" && idValido(d.id) ? d.id : novoId();
        while (ids.has(id)) id = novoId();
        ids.add(id);
        const out = { id, data: d.data, itens, criadoEm: Number(d.criadoEm) > 0 ? Number(d.criadoEm) : agora };
        const recebido = Number(d.recebido);
        if (Number.isFinite(recebido) && recebido > 0) {
            out.recebido = arred(recebido);
            // de quais vendas (ou aluguéis só de caixas) saiu o aluguel recebido na devolução,
            // para desfazer certo se apagar a devolução
            const pagamentos = [];
            (Array.isArray(d.pagamentos) ? d.pagamentos : []).forEach(x => {
                if (!ehObjeto(x) || !Number.isFinite(Number(x.valor)) || Number(x.valor) <= 0) return;
                const valor = arred(Number(x.valor));
                if (typeof x.vendaId === "string" && idValido(x.vendaId)) pagamentos.push({ vendaId: x.vendaId, valor });
                else if (typeof x.aluguelId === "string" && mapaAlugueis.has(x.aluguelId) && clienteId) {
                    pagamentos.push({ aluguelId: mapaAlugueis.get(x.aluguelId), clienteId, valor });
                }
            });
            if (pagamentos.length) out.pagamentos = pagamentos;
        }
        const obs = corta(d.obs, 120);
        if (obs) out.obs = obs;
        saida.push(out);
    });
    return saida;
}

// entrada: objeto lido do arquivo (qualquer coisa, inclusive lixo)
// devolve { ok, erro?, versao, clientes, estoque, vendas, ajustes, descartados, avisos, contagem }
// retiradas de uma venda (caminhões que levaram parte das mudas); as inválidas ficam de fora
function normalizarRetiradas(lista, refProduto, agora) {
    if (!Array.isArray(lista)) return { retiradas: [], ignoradas: 0 };
    const ids = new Set();
    const retiradas = [];
    let ignoradas = 0;
    lista.forEach(r => {
        if (!ehObjeto(r) || !Array.isArray(r.itens) || !ehDataISO(r.data)) { ignoradas++; return; }
        const itens = [];
        r.itens.forEach(i => {
            if (!ehObjeto(i)) return;
            const q = Number(i.quantidade);
            if (!Number.isInteger(q) || q < 1) return;
            const item = { produtoId: refProduto(i.produtoId), quantidade: q };
            const produto = corta(i.produto, 200);
            if (produto) item.produto = produto;
            itens.push(item);
        });
        if (!itens.length) { ignoradas++; return; }
        let id = typeof r.id === "string" && idValido(r.id) ? r.id : novoId();
        while (ids.has(id)) id = novoId();
        ids.add(id);
        const saida = { id, data: r.data, itens, criadoEm: Number(r.criadoEm) > 0 ? Number(r.criadoEm) : agora };
        const obs = corta(r.obs, 120);
        if (obs) saida.obs = obs;
        const cargas = normalizarCargas(r.cargas, refProduto);
        if (cargas.length) saida.cargas = cargas;
        retiradas.push(saida);
    });
    return { retiradas, ignoradas };
}

export function normalizarBackup(entrada, { agora = Date.now(), renovarLixeira = false } = {}) {
    const falha = erro => ({
        ok: false, erro, versao: 0, clientes: [], estoque: [], vendas: [], ajustes: [],
        descartados: [], avisos: [], contagem: { clientes: 0, estoque: 0, vendas: 0, ajustes: 0 }
    });

    if (!ehObjeto(entrada)) return falha("Esse arquivo não é um backup do Viveiro Café.");
    if (!Array.isArray(entrada.clientes) || !Array.isArray(entrada.estoque) || !Array.isArray(entrada.vendas)) {
        return falha("Esse arquivo não tem clientes, estoque e vendas — não parece um backup do Viveiro Café.");
    }
    const versao = entrada.versao === undefined ? 1 : Number(entrada.versao);
    if (!Number.isFinite(versao) || versao < 1) return falha("Não foi possível identificar a versão desse backup.");
    if (versao > VERSAO_BACKUP) return falha("Esse backup é de uma versão mais nova do app. Atualize o app e tente de novo.");

    const legado = versao === 1;
    const opc = { agora, renovarLixeira };
    const descartados = [];
    const avisos = [];
    const descartar = (tipo, indice, motivo) => descartados.push({ tipo, indice, motivo });

    // ids de cada coleção: antigo → definitivo (ids estranhos ganham um id novo; as vendas acompanham)
    function gerenciarIds(lista, tipo) {
        const mapa = new Map();
        const usados = new Set();
        lista.forEach((item, i) => {
            if (!ehObjeto(item)) return;
            let id = typeof item.id === "string" || typeof item.id === "number" ? String(item.id) : "";
            let novo = id;
            if (!idValido(novo)) novo = novoId();
            if (usados.has(novo)) { mapa.set(`dup:${i}`, null); return; }
            usados.add(novo);
            mapa.set(`i:${i}`, novo);
            if (id) mapa.set(id, novo);
        });
        return mapa;
    }

    const mapaClientes = gerenciarIds(entrada.clientes, "cliente");
    const mapaEstoque = gerenciarIds(entrada.estoque, "variedade");

    // ----- clientes -----
    const clientes = [];
    entrada.clientes.forEach((c, i) => {
        if (!ehObjeto(c)) return descartar("cliente", i, "item inválido");
        const id = mapaClientes.get(`i:${i}`);
        if (!id) return descartar("cliente", i, "id repetido");
        const nome = corta(c.nome, 200);
        if (!nome) return descartar("cliente", i, "sem nome");
        const out = {
            id, nome,
            telefone: corta(c.telefone, 40),
            cidade: corta(c.cidade, 120),
            criadoEm: criadoEmDe(c, id, i, legado)
        };
        const doc = corta(c.documento, 20);
        if (doc) out.documento = doc;
        const { alugueis, mapa: mapaAlugueis } = normalizarAlugueis(c.alugueis, agora);
        if (alugueis.length) {
            out.alugueis = alugueis;
            const pagos = normalizarAlugueisPagos(c.alugueisPagos, mapaAlugueis);
            if (Object.keys(pagos).length) out.alugueisPagos = pagos;
        }
        const devolucoes = normalizarDevolucoes(c.devolucoes, agora, { clienteId: id, mapaAlugueis });
        if (devolucoes.length) out.devolucoes = devolucoes;
        const url = urlSegura(c.contratoUrl);
        if (url) {
            out.contratoUrl = url;
            out.contratoNome = corta(c.contratoNome, 200) || "contrato.pdf";
        } else if (c.contratoUrl) avisos.push(`O contrato de "${nome}" foi ignorado (link não seguro).`);
        camposLixeira(c, out, opc);
        clientes.push(out);
    });

    // ----- estoque -----
    const estoque = [];
    entrada.estoque.forEach((e, i) => {
        if (!ehObjeto(e)) return descartar("variedade", i, "item inválido");
        const id = mapaEstoque.get(`i:${i}`);
        if (!id) return descartar("variedade", i, "id repetido");
        const nome = corta(e.nome, 200);
        if (!nome) return descartar("variedade", i, "sem nome");
        const q = Number(e.quantidade);
        if (!Number.isFinite(q)) return descartar("variedade", i, "quantidade inválida");
        const out = { id, nome, quantidade: Math.round(q), criadoEm: criadoEmDe(e, id, i, legado) };
        if (!Number.isInteger(q)) avisos.push(`A quantidade de "${nome}" foi arredondada para ${out.quantidade}.`);
        if (typeof e.minimo === "number" && Number.isFinite(e.minimo) && e.minimo >= 0) out.minimo = Math.round(e.minimo);
        camposLixeira(e, out, opc);
        estoque.push(out);
    });

    // ----- vendas -----
    const refCliente = id => (id !== undefined && mapaClientes.has(String(id)) ? mapaClientes.get(String(id)) : (idValido(String(id ?? "")) ? String(id) : ""));
    const refProduto = id => (id !== undefined && id !== null && mapaEstoque.has(String(id)) ? mapaEstoque.get(String(id)) : (idValido(String(id ?? "")) ? String(id) : null));

    const idsVendas = new Set();
    const vendas = [];
    entrada.vendas.forEach((v, i) => {
        if (!ehObjeto(v)) return descartar("venda", i, "item inválido");

        let itensBrutos;
        if (Array.isArray(v.itens)) itensBrutos = v.itens;
        else itensBrutos = [{ produtoId: v.produtoId, produto: v.produto, quantidade: v.quantidade, valor: v.valor }];

        const itens = [];
        itensBrutos.forEach(it => {
            if (!ehObjeto(it)) return;
            const produto = corta(it.produto, 200);
            const qtd = Number(it.quantidade);
            if (!produto || !Number.isFinite(qtd) || qtd < 1) return;
            let valor = null;
            if (it.valor !== null && it.valor !== undefined) {
                const n = Number(it.valor);
                if (!Number.isFinite(n) || n < 0) return;
                valor = arred(n);
            }
            itens.push({ produtoId: refProduto(it.produtoId), produto, quantidade: Math.round(qtd), valor });
        });
        if (!itens.length) return descartar("venda", i, "sem variedades válidas");

        let id = typeof v.id === "string" || typeof v.id === "number" ? String(v.id) : "";
        if (!idValido(id)) id = novoId();
        if (idsVendas.has(id)) return descartar("venda", i, "id repetido");
        idsVendas.add(id);

        // vendas muito antigas não tinham "status" nem "valorPago": eram sempre pagas por inteiro
        let pago = Number(v.valorPago);
        if (!Number.isFinite(pago) || pago < 0) {
            const totalAntigo = itens.every(it => it.valor !== null) ? itens.reduce((s, it) => s + it.valor, 0) : 0;
            pago = v.status === undefined && v.valorPago === undefined && legado ? totalAntigo : 0;
        }

        const out = {
            id,
            clienteId: refCliente(v.clienteId),
            itens,
            valorPago: arred(pago),
            data: ehDataISO(v.data) ? v.data : "",
            criadoEm: criadoEmDe(v, id, i, legado)
        };
        const nomeCliente = corta(v.clienteNome, 200);
        if (nomeCliente) out.clienteNome = nomeCliente;
        if (typeof v.entregue === "boolean") out.entregue = v.entregue;
        if (ehDataISO(v.retirada)) out.retirada = v.retirada;
        if (Number(v.entregueEm) > 0) out.entregueEm = Number(v.entregueEm);
        if (v.cancelada === true) {
            out.cancelada = true;
            out.canceladaEm = Number(v.canceladaEm) > 0 ? Number(v.canceladaEm) : agora;
        }
        const aluguelPago = Number(v.aluguelPago);
        if (Number.isFinite(aluguelPago) && aluguelPago > 0) out.aluguelPago = arred(aluguelPago);
        const { retiradas, ignoradas } = normalizarRetiradas(v.retiradas, refProduto, agora);
        if (retiradas.length) out.retiradas = retiradas;
        if (ignoradas) avisos.push(`${plural(ignoradas, "retirada incompleta foi ignorada", "retiradas incompletas foram ignoradas")} na venda de ${nomeCliente || "um cliente"}.`);
        camposLixeira(v, out, opc);
        vendas.push(out);
    });

    // ----- ajustes de estoque (só no formato novo) -----
    const ajustes = [];
    const idsAjustes = new Set();
    (Array.isArray(entrada.ajustes) ? entrada.ajustes : []).forEach((a, i) => {
        if (!ehObjeto(a)) return descartar("ajuste", i, "item inválido");
        const quantidade = Number(a.quantidade);
        if (!TIPOS_AJUSTE.includes(a.tipo) || !Number.isFinite(quantidade) || quantidade === 0) {
            return descartar("ajuste", i, "dados inválidos");
        }
        let id = typeof a.id === "string" ? a.id : "";
        if (!idValido(id)) id = novoId();
        if (idsAjustes.has(id)) return descartar("ajuste", i, "id repetido");
        idsAjustes.add(id);
        ajustes.push({
            id,
            produtoId: refProduto(a.produtoId),
            produto: corta(a.produto, 200),
            tipo: a.tipo,
            quantidade: Math.round(quantidade),
            motivo: corta(a.motivo, 300),
            data: ehDataISO(a.data) ? a.data : "",
            criadoEm: criadoEmDe(a, id, i, false)
        });
    });

    const viveiro = normalizarViveiro(entrada.viveiro);
    const caixas = normalizarCaixas(entrada.caixas);
    return {
        ok: true,
        versao,
        ...(viveiro.nome ? { viveiro } : {}),
        ...(caixas ? { caixas } : {}),
        clientes, estoque, vendas, ajustes,
        descartados,
        avisos,
        contagem: { clientes: clientes.length, estoque: estoque.length, vendas: vendas.length, ajustes: ajustes.length }
    };
}

// "12 clientes, 5 variedades e 87 vendas"
export function resumoBackup(c) {
    return `${plural(c.clientes, "cliente", "clientes")}, ${plural(c.estoque, "variedade", "variedades")} e ${plural(c.vendas, "venda", "vendas")}`;
}

export function textoDescartados(descartados) {
    if (!descartados.length) return "";
    const n = descartados.length;
    return `${plural(n, "item foi ignorado", "itens foram ignorados")} por estar${n === 1 ? "" : "em"} incompleto${n === 1 ? "" : "s"} ou repetido${n === 1 ? "" : "s"}.`;
}

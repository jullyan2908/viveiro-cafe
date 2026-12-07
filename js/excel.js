// ======================================
// Planilha Excel (.xlsx)
// Recebe a biblioteca (XLSX) de fora, assim dá para testar em Node.
// Abas: Clientes, Estoque, Vendas (um pedido por linha), Itens vendidos e Retiradas (cada caminhão).
// Quem usa caixas ganha também a aba Caixas (cada saída de caixas, quantos dias e o aluguel)
// e colunas de caixas e aluguel nas outras abas.
// Vendas canceladas e itens da lixeira não entram (as caixas delas, sim: continuam com o cliente).
// ======================================

import { arred, ehDataISO, dataLocal, comparar } from "./util.js";
import {
    itensDaVenda, quantidadeVenda, totalVenda, pagoVenda, saldoVenda, statusVenda, entregaVenda,
    vendaAtiva, ordenarVendas, resumoItens, nomeDoCliente, situacaoEstoque, minimoDe, devedores,
    situacaoRetiradas, retiradasDaVenda, ordenarRetiradas, chaveItem
} from "./regras.js";
import { configCaixas, usaCaixas, cargasDaRetirada, linhasDaRetirada, situacaoCaixasCliente, aluguelDaVenda, aluguelDoCliente, alugueisDoCliente, nomeTipo } from "./caixas.js";

const MOEDA = '"R$" #,##0.00';
const DATA = "dd/mm/yyyy";

const ROTULO_SITUACAO = {
    sem_preco: "Preço a definir",
    reservado: "Reservado",
    parcial: "Parcial (sinal)",
    pago: "Pago"
};
const ROTULO_ESTOQUE = { ok: "Ok", baixo: "Baixo", zerado: "Zerado", negativo: "Negativo" };
const ROTULO_ENTREGA = { pendente: "A entregar", entregue: "Entregue", nao_controlada: "" };

// só a primeira linha leva o estilo de cabeçalho
const estiloCabecalho = {
    font: { bold: true, color: { rgb: "FFFFFF" } },
    fill: { patternType: "solid", fgColor: { rgb: "7C9A54" } },
    alignment: { horizontal: "center", vertical: "center" }
};

const cab = texto => ({ v: texto, t: "s", s: estiloCabecalho });
const texto = valor => ({ v: String(valor ?? ""), t: "s" });
const num = valor => ({ v: Number(valor) || 0, t: "n" });
const moeda = valor => ({ v: arred(valor), t: "n", z: MOEDA });

// Data de verdade (número de série do Excel com formato de data): ordena e filtra certo.
// Calculado em UTC para não depender do fuso de quem gera o arquivo.
function data(iso) {
    if (!ehDataISO(iso)) return texto("");
    const serie = Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000);
    return { v: serie, t: "n", z: DATA };
}

function aba(XLSX, cabecalhos, linhas, larguras) {
    const ws = XLSX.utils.aoa_to_sheet([cabecalhos.map(cab), ...linhas]);
    ws["!cols"] = larguras.map(wch => ({ wch }));
    const ultimaColuna = XLSX.utils.encode_col(cabecalhos.length - 1);
    ws["!autofilter"] = { ref: `A1:${ultimaColuna}${Math.max(1, linhas.length + 1)}` };
    return ws;
}

// caixas: meta/app.caixas (tipos e aviso); hoje: "aaaa-mm-dd" (para contar os dias do aluguel)
export function montarPlanilha(XLSX, { clientes = [], estoque = [], vendas = [], caixas = null, hoje = "" }) {
    const wb = XLSX.utils.book_new();

    const clientesAtivos = clientes.filter(c => !c.removido);
    const clientesPorId = new Map(clientes.map(c => [c.id, c]));
    const deveDe = new Map(devedores(vendas, clientesPorId).map(d => [d.clienteId, d.saldo]));
    const ativas = ordenarVendas(vendas.filter(vendaAtiva)).reverse(); // da mais antiga para a mais nova

    // ----- caixas: só aparecem para quem usa -----
    const comCaixas = usaCaixas(configCaixas({ caixas })) ||
        vendas.some(v => v && !v.removido && retiradasDaVenda(v).some(r => cargasDaRetirada(r).length > 0)) ||
        clientes.some(c => alugueisDoCliente(c).length > 0);
    const dia = ehDataISO(hoje) ? hoje : dataLocal();
    const situacoes = new Map();
    const caixasDe = clienteId => {
        if (!situacoes.has(clienteId)) {
            const cliente = clientesPorId.get(clienteId) || { id: clienteId, devolucoes: [] };
            situacoes.set(clienteId, situacaoCaixasCliente(vendas, cliente, dia));
        }
        return situacoes.get(clienteId);
    };
    // vendas e aluguéis só de caixas
    const aluguelFaltaDe = clienteId => {
        const cliente = clientesPorId.get(clienteId) || { id: clienteId, devolucoes: [] };
        return aluguelDoCliente(vendas, cliente, caixasDe(clienteId)).falta;
    };

    XLSX.utils.book_append_sheet(wb, aba(XLSX,
        ["Nome", "CPF/CNPJ", "Telefone", "Cidade", "Deve", "Contrato", ...(comCaixas ? ["Caixas com ele", "Aluguel a receber"] : [])],
        clientesAtivos.map(c => [
            texto(c.nome), texto(c.documento || ""), texto(c.telefone), texto(c.cidade), moeda(deveDe.get(c.id) || 0), texto(c.contratoUrl || ""),
            ...(comCaixas ? [num(caixasDe(c.id).comCliente), moeda(aluguelFaltaDe(c.id))] : [])
        ]),
        [30, 20, 18, 22, 14, 40, ...(comCaixas ? [14, 18] : [])]), "Clientes");

    XLSX.utils.book_append_sheet(wb, aba(XLSX,
        ["Variedade", "Quantidade", "Mínimo", "Situação"],
        estoque.filter(e => !e.removido).map(e => [texto(e.nome), num(e.quantidade), num(minimoDe(e)), texto(ROTULO_ESTOQUE[situacaoEstoque(e)])]),
        [30, 14, 12, 12]), "Estoque");

    // quanto já saiu e quanto falta sair (vazio nas vendas de antes do controle de entrega)
    const retiradoEFalta = v => {
        const entrega = entregaVenda(v);
        if (entrega === "nao_controlada") return [texto(""), texto("")];
        const sit = situacaoRetiradas(v);
        if (entrega === "entregue" && !retiradasDaVenda(v).length) return [num(sit.total), num(0)];
        return [num(sit.retirado), num(sit.falta)];
    };

    // o aluguel fica em colunas próprias, fora do valor e do "falta receber" das mudas
    const aluguelDaLinha = v => {
        const a = aluguelDaVenda(v, caixasDe(v.clienteId));
        return a.temCaixas || a.pago > 0 ? [moeda(a.aluguel), moeda(a.pago)] : [texto(""), texto("")];
    };

    XLSX.utils.book_append_sheet(wb, aba(XLSX,
        ["Data", "Cliente", "Mudas", "Quantidade", "Valor", "Situação", "Valor pago", "Falta receber", "Entrega", "Retirado", "Falta retirar", "Retirada prevista",
            ...(comCaixas ? ["Aluguel de caixas", "Aluguel recebido"] : [])],
        ativas.map(v => {
            const total = totalVenda(v);
            return [
                data(v.data),
                texto(nomeDoCliente(v, clientesPorId)),
                texto(resumoItens(itensDaVenda(v))),
                num(quantidadeVenda(v)),
                total === null ? texto("A definir") : moeda(total),
                texto(ROTULO_SITUACAO[statusVenda(v)]),
                moeda(pagoVenda(v)),
                total === null ? texto("") : moeda(saldoVenda(v)),
                texto(ROTULO_ENTREGA[entregaVenda(v)]),
                ...retiradoEFalta(v),
                data(v.retirada),
                ...(comCaixas ? aluguelDaLinha(v) : [])
            ];
        }),
        [12, 28, 40, 12, 14, 18, 14, 14, 12, 12, 14, 16, ...(comCaixas ? [18, 18] : [])]), "Vendas");

    const linhasItens = [];
    ativas.forEach(v => {
        itensDaVenda(v).forEach(i => {
            const tem = i.valor !== null && i.valor !== undefined;
            linhasItens.push([
                data(v.data),
                texto(nomeDoCliente(v, clientesPorId)),
                texto(i.produto),
                num(i.quantidade),
                tem && i.quantidade > 0 ? moeda(i.valor / i.quantidade) : texto("A definir"),
                tem ? moeda(i.valor) : texto("A definir")
            ]);
        });
    });
    XLSX.utils.book_append_sheet(wb, aba(XLSX,
        ["Data", "Cliente", "Variedade", "Quantidade", "Preço por muda", "Valor do item"],
        linhasItens, [12, 28, 30, 12, 16, 16]), "Itens vendidos");

    // uma linha por variedade de cada retirada, da mais antiga para a mais nova
    // (com caixas: uma linha por variedade e jeito que foi: "40 caixas de 54", "a granel")
    const linhasRetiradas = [];
    ativas.forEach(v => {
        const nomes = new Map(itensDaVenda(v).map(i => [chaveItem(i), i.produto]));
        ordenarRetiradas(retiradasDaVenda(v)).reverse().forEach(r => {
            const base = { data: r.data || "", criadoEm: Number(r.criadoEm) || 0 };
            const cliente = texto(nomeDoCliente(v, clientesPorId));
            if (comCaixas) {
                linhasDaRetirada(r, v).forEach(l => linhasRetiradas.push({
                    ...base,
                    linha: [data(r.data), cliente, texto(l.produto), num(l.quantidade), texto(l.comoFoi), l.caixas ? num(l.caixas) : texto(""), texto(r.obs || "")]
                }));
                return;
            }
            r.itens.forEach(i => linhasRetiradas.push({
                ...base,
                linha: [data(r.data), cliente, texto(i.produto || nomes.get(chaveItem(i)) || ""), num(i.quantidade), texto(r.obs || "")]
            }));
        });
    });
    linhasRetiradas.sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.criadoEm - b.criadoEm));
    XLSX.utils.book_append_sheet(wb, aba(XLSX,
        comCaixas ? ["Data", "Cliente", "Variedade", "Quantidade", "Como foi", "Caixas", "Observação"] : ["Data", "Cliente", "Variedade", "Quantidade", "Observação"],
        linhasRetiradas.map(l => l.linha), comCaixas ? [12, 28, 30, 12, 18, 10, 34] : [12, 28, 30, 12, 34]), "Retiradas");

    if (comCaixas) {
        // cada saída de caixas (e, se voltaram aos poucos, cada parte que voltou), com os dias e o aluguel;
        // Origem: "Venda" (foram com mudas) ou "Só caixas" (aluguel sem mudas)
        const clientesComCaixas = [...new Set([
            ...vendas.filter(v => v && !v.removido && v.clienteId).map(v => v.clienteId),
            ...clientes.filter(c => alugueisDoCliente(c).length).map(c => c.id)
        ])];
        const linhasCaixas = [];
        clientesComCaixas.forEach(id => {
            const nome = texto(clientesPorId.get(id)?.nome || vendas.find(v => v.clienteId === id)?.clienteNome || "Cliente removido");
            caixasDe(id).porcoes.forEach(p => linhasCaixas.push({
                chave: [p.lote.data, p.devolvidaEm || "9999-99-99", nome.v],
                linha: [data(p.lote.data), nome, texto(p.lote.aluguelId ? "Só caixas" : "Venda"), texto(nomeTipo(p.lote)), num(p.caixas),
                    p.devolvidaEm ? data(p.devolvidaEm) : texto("Com o cliente"), num(p.dias), moeda(p.lote.aluguelDia), moeda(p.valor)]
            }));
        });
        linhasCaixas.sort((a, b) => comparar(a.chave[0], b.chave[0]) || comparar(a.chave[1], b.chave[1]) || comparar(a.chave[2], b.chave[2]));
        XLSX.utils.book_append_sheet(wb, aba(XLSX,
            ["Saída", "Cliente", "Origem", "Caixa", "Caixas", "Voltou em", "Dias", "Aluguel por caixa por dia", "Aluguel"],
            linhasCaixas.map(l => l.linha), [12, 28, 12, 14, 10, 14, 8, 22, 14]), "Caixas");
    }

    return wb;
}

// bytes do arquivo .xlsx
export function gerarXlsx(XLSX, dados) {
    return XLSX.write(montarPlanilha(XLSX, dados), { type: "array", bookType: "xlsx" });
}

export const nomeArquivoExcel = (hoje = new Date()) => {
    const p = n => String(n).padStart(2, "0");
    return `viveiro-cafe-${hoje.getFullYear()}-${p(hoje.getMonth() + 1)}-${p(hoje.getDate())}.xlsx`;
};


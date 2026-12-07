// ======================================
// Comprovante de venda: os dados, o HTML (prévia no app e impressão) e o PDF.
// Não é nota fiscal. Sem DOM: dá para testar em Node (o PDF recebe a biblioteca jsPDF de fora).
// ======================================

import {
    html, raw, dinheiro, numero, dataBR, dataLocal, normalizar, telefoneParaExibir, telefoneValido,
    mascararTelefone, erroDocumento, formatarDocumento
} from "./util.js";
import {
    itensDaVenda, totalVenda, pagoVenda, saldoVenda, statusVenda, entregaVenda, situacaoRetiradas, chaveItem,
    quantidadeDaRetirada
} from "./regras.js";
import { cargasDaRetirada, linhasDaRetirada, situacaoCaixasCliente, aluguelDaVenda, descricaoPorCabe, juntarComE, voltouNoMesmoDia } from "./caixas.js";

// ---------- dados do viveiro (o cabeçalho do comprovante) ----------

// campo → tamanho máximo
export const CAMPOS_VIVEIRO = { nome: 120, documento: 20, inscricao: 40, renasem: 40, endereco: 160, cidade: 80, telefone: 40, pix: 100 };

export function normalizarViveiro(entrada) {
    const o = entrada && typeof entrada === "object" ? entrada : {};
    const saida = {};
    for (const [campo, max] of Object.entries(CAMPOS_VIVEIRO)) {
        saida[campo] = String(o[campo] ?? "").replace(/\s+/g, " ").trim().slice(0, max);
    }
    return saida;
}

export function validarViveiro(campos) {
    const dados = normalizarViveiro(campos);
    const erros = {};
    if (!dados.nome) erros.nome = "Informe o nome do viveiro";
    const erroDoc = erroDocumento(dados.documento);
    if (erroDoc) erros.documento = erroDoc;
    else if (dados.documento) dados.documento = formatarDocumento(dados.documento);
    if (dados.telefone) {
        if (telefoneValido(dados.telefone)) dados.telefone = mascararTelefone(dados.telefone);
        else erros.telefone = "Informe o telefone com DDD (10 ou 11 números)";
    }
    return { ok: !Object.keys(erros).length, erros, dados };
}

// ---------- os dados do comprovante ----------

// "Nº" curto e fácil de falar ao telefone, tirado do código da venda
export const codigoDaVenda = id => String(id || "").replace(/[^0-9a-z]/gi, "").slice(0, 6).toUpperCase() || "SEM-NUMERO";

const ROTULO_PAGAMENTO = { pago: "Pago", parcial: "Parcial", reservado: "A receber", sem_preco: "Preço a definir", cancelada: "Venda cancelada" };

const hora = d => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export function nomeArquivoComprovante(nomeCliente, data) {
    const slug = normalizar(nomeCliente).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "cliente";
    return `comprovante-${slug}${data ? "-" + data : ""}.pdf`;
}

function secaoRetirada(venda) {
    const entrega = entregaVenda(venda);
    if (entrega === "nao_controlada") return null;
    const sit = situacaoRetiradas(venda);
    if (sit.retiradas.length) {
        const multi = sit.itens.length > 1;
        const nomes = new Map(itensDaVenda(venda).map(i => [chaveItem(i), i.produto]));
        const linhas = sit.retiradas.slice().reverse().map(r => ({
            data: dataBR(r.data),
            quantidade: numero(quantidadeDaRetirada(r)),
            obs: [
                multi ? r.itens.map(i => `${numero(i.quantidade)} ${i.produto || nomes.get(chaveItem(i)) || ""}`.trim()).join(", ") : "",
                r.obs || ""
            ].filter(Boolean).join(". ")
        }));
        let resumo;
        if (sit.falta > 0) resumo = `Já saíram ${numero(sit.retirado)} de ${numero(sit.total)} mudas; faltam ${numero(sit.falta)}.`;
        else resumo = sit.total === 1 ? "A muda já foi retirada." : `Todas as ${numero(sit.total)} mudas já foram retiradas.`;
        // com caixas: uma linha por variedade e jeito que foi (caixas de 54, de 45, a granel) em cada caminhão
        const detalhado = sit.retiradas.some(r => cargasDaRetirada(r).length > 0);
        const grupos = detalhado ? sit.retiradas.slice().reverse().map(r => ({
            data: dataBR(r.data),
            obs: r.obs || "",
            linhas: linhasDaRetirada(r, venda).map(l => ({ produto: l.produto, comoFoi: l.comoFoi, quantidade: numero(l.quantidade) }))
        })) : [];
        return { linhas, resumo, curto: `${numero(sit.retirado)} de ${numero(sit.total)} mudas`, detalhado, grupos };
    }
    if (entrega === "entregue") {
        const quando = Number(venda.entregueEm) > 0 ? dataBR(dataLocal(new Date(Number(venda.entregueEm)))) : "";
        return { linhas: [], resumo: quando ? `Mudas entregues em ${quando}.` : "Mudas entregues.", curto: "Entregue", detalhado: false, grupos: [] };
    }
    return {
        linhas: [],
        resumo: `Nenhuma muda retirada ainda.${venda.retirada ? ` Retirada prevista para ${dataBR(venda.retirada)}.` : ""}`,
        curto: `0 de ${numero(sit.total)} mudas`,
        detalhado: false,
        grupos: []
    };
}

// "R$ 1,00 por caixa por dia" (ou o valor de cada tamanho, se forem diferentes)
function textoTaxaDasCaixas(porcoes) {
    const valores = [...new Set(porcoes.map(p => p.lote.aluguelDia))];
    if (valores.length === 1) return `${dinheiro(valores[0])} por caixa por dia`;
    const porCabe = new Map();
    porcoes.forEach(p => {
        if (!porCabe.has(p.lote.cabe)) porCabe.set(p.lote.cabe, new Set());
        porCabe.get(p.lote.cabe).add(p.lote.aluguelDia);
    });
    if ([...porCabe.values()].some(v => v.size > 1)) return "Aluguel por caixa e por dia";
    return juntarComE([...porCabe].sort((a, b) => b[0] - a[0]).map(([cabe, v], i) =>
        `${dinheiro([...v][0])} ${i ? "a" : "por dia a caixa"} de ${numero(cabe)}`));
}

// O aluguel das caixas desta venda: fica fora do total das mudas e tem o seu próprio "recebido".
// As devoluções são do cliente; por isso a conta usa todas as vendas dele (as mais antigas voltam primeiro).
function secaoAluguel(venda, cliente, vendas, hoje) {
    const cli = cliente || { id: venda.clienteId, devolucoes: [] };
    const todas = [venda, ...(Array.isArray(vendas) ? vendas : []).filter(v => v && v.id !== venda.id)];
    const sit = situacaoCaixasCliente(todas, cli, hoje);
    const a = aluguelDaVenda(venda, sit);
    if (!a.temCaixas) return null;
    const porcoes = sit.porVenda.get(venda.id)?.porcoes || [];
    const caixasQueSairam = a.linhas.reduce((s, l) => s + l.caixas, 0);
    let resumo;
    if (a.comCliente > 0 && a.porDia > 0) {
        resumo = a.comCliente === 1
            ? `Enquanto a caixa estiver com o cliente, o aluguel sobe ${dinheiro(a.porDia)} por dia.`
            : `Enquanto as ${numero(a.comCliente)} caixas estiverem com o cliente, o aluguel sobe ${dinheiro(a.porDia)} por dia.`;
    } else if (a.comCliente > 0) {
        resumo = a.comCliente === 1 ? "Uma caixa ainda está com o cliente." : `${numero(a.comCliente)} caixas ainda estão com o cliente.`;
    } else {
        resumo = caixasQueSairam === 1 ? "A caixa já voltou." : "Todas as caixas já voltaram.";
    }
    const taxa = textoTaxaDasCaixas(porcoes);
    return {
        aParte: "Cobrado à parte, fora do total da venda.",
        nota: `${taxa.charAt(0).toUpperCase()}${taxa.slice(1)}, do dia que sai até o dia que volta. Se volta no mesmo dia, conta 1 diária.`,
        rotuloDias: a.linhas.some(l => l.volta) ? "Dias" : `Dias até ${dataBR(hoje).slice(0, 5)}`,
        linhas: a.linhas.map(l => ({
            saida: dataBR(l.saida),
            volta: !l.volta ? "" : `${l.caixas === 1 ? "voltou" : "voltaram"} ${voltouNoMesmoDia(l) ? "no mesmo dia" : `em ${dataBR(l.volta)}`}`,
            caixas: descricaoPorCabe(l.porCabe),
            dias: numero(l.dias),
            valor: dinheiro(l.valor)
        })),
        totalCaixas: caixasQueSairam === 1 ? "1 caixa" : `${numero(caixasQueSairam)} caixas`,
        total: dinheiro(a.aluguel),
        recebido: dinheiro(a.pago),
        falta: dinheiro(a.falta),
        resumo
    };
}

// vendas: todas as vendas (para a conta das caixas, que é do cliente). Sem elas, conta só esta venda.
export function montarComprovante({ venda, cliente = null, viveiro = {}, agora = new Date(), vendas = null }) {
    const viv = normalizarViveiro(viveiro);
    const itens = itensDaVenda(venda).map(i => {
        const quantidade = Number(i.quantidade) || 0;
        const temPreco = i.valor !== null && i.valor !== undefined && i.valor !== "" && Number.isFinite(Number(i.valor));
        const valor = temPreco ? Number(i.valor) : null;
        return {
            produto: String(i.produto || "Variedade sem nome"),
            quantidade: numero(quantidade),
            preco: valor !== null && quantidade > 0 ? dinheiro(valor / quantidade) : "A definir",
            valor: valor !== null ? dinheiro(valor) : "A definir"
        };
    });
    const total = totalVenda(venda);
    const falta = saldoVenda(venda);
    const nomeCliente = cliente?.nome || venda.clienteNome || "Cliente removido";

    return {
        codigo: codigoDaVenda(venda.id),
        emitido: { data: dataBR(dataLocal(agora)), hora: hora(agora) },
        viveiro: {
            nome: viv.nome || "Viveiro",
            linhas: [
                viv.documento && `CPF/CNPJ ${viv.documento}`,
                viv.inscricao && `Inscrição estadual de produtor ${viv.inscricao}`,
                viv.renasem && `RENASEM ${viv.renasem}`,
                [viv.endereco, viv.cidade].filter(Boolean).join(", "),
                viv.telefone && `Telefone ${telefoneParaExibir(viv.telefone)}`
            ].filter(Boolean)
        },
        cliente: {
            nome: nomeCliente,
            linhas: [
                cliente?.documento && `CPF/CNPJ ${cliente.documento}`,
                cliente?.cidade,
                cliente?.telefone && telefoneParaExibir(cliente.telefone)
            ].filter(Boolean)
        },
        dataVenda: venda.data ? dataBR(venda.data) : "",
        pagamento: ROTULO_PAGAMENTO[statusVenda(venda)] || "",
        itens,
        total: total === null ? "A definir" : dinheiro(total),
        recebido: dinheiro(pagoVenda(venda)),
        falta: falta === null ? "A definir" : dinheiro(falta),
        pix: falta !== null && falta > 0 && viv.pix ? viv.pix : "",
        retirada: secaoRetirada(venda),
        aluguel: secaoAluguel(venda, cliente, vendas, dataLocal(agora)),
        nomeArquivo: nomeArquivoComprovante(nomeCliente, venda.data)
    };
}

// ---------- HTML: a mesma marcação serve para a prévia no app e para imprimir ----------

const linhasHtml = linhas => html`${linhas.map((l, i) => html`${i ? raw("<br>") : ""}${l}`)}`;

export function htmlComprovante(d) {
    return html`
        <article class="comprovante" aria-label="Comprovante de venda de ${d.cliente.nome}">
            <header class="comp-topo">
                <div class="comp-viveiro">
                    <p class="comp-nome">${d.viveiro.nome}</p>
                    ${d.viveiro.linhas.length ? html`<p class="comp-linhas num">${linhasHtml(d.viveiro.linhas)}</p>` : ""}
                </div>
                <div class="comp-titulo">
                    <h3>Comprovante de venda</h3>
                    <p class="comp-numero num">Nº ${d.codigo}</p>
                    <p class="comp-linhas num">Emitido em ${d.emitido.data}</p>
                </div>
            </header>

            <div class="comp-partes">
                <div>
                    <p class="comp-rotulo">Cliente</p>
                    <p class="comp-cliente">${d.cliente.nome}</p>
                    ${d.cliente.linhas.length ? html`<p class="comp-linhas num">${linhasHtml(d.cliente.linhas)}</p>` : ""}
                </div>
                <dl class="comp-venda">
                    ${d.dataVenda ? html`<div><dt>Data da venda</dt><dd class="num">${d.dataVenda}</dd></div>` : ""}
                    <div><dt>Pagamento</dt><dd>${d.pagamento}</dd></div>
                    ${d.retirada ? html`<div><dt>Retirada</dt><dd class="num">${d.retirada.curto}</dd></div>` : ""}
                </dl>
            </div>

            <table class="comp-itens">
                <caption>Mudas vendidas</caption>
                <thead><tr>
                    <th scope="col">Variedade</th>
                    <th scope="col" class="direita">Quantidade</th>
                    <th scope="col" class="direita comp-col-preco">Preço por muda</th>
                    <th scope="col" class="direita">Valor</th>
                </tr></thead>
                <tbody>
                    ${d.itens.map(i => html`
                        <tr>
                            <td>${i.produto}<span class="comp-preco num">${i.preco === "A definir" ? "Preço a definir" : `${i.preco} por muda`}</span></td>
                            <td class="direita num">${i.quantidade}</td>
                            <td class="direita num comp-col-preco">${i.preco}</td>
                            <td class="direita num">${i.valor}</td>
                        </tr>`)}
                </tbody>
            </table>
            <p class="comp-total"><span>Total da venda</span><strong class="num">${d.total}</strong></p>

            <div class="comp-baixo${d.retirada?.detalhado ? " comp-detalhado" : ""}">
                <section class="comp-pagamento">
                    <p class="comp-rotulo">${d.aluguel ? "Pagamento das mudas" : "Pagamento"}</p>
                    <dl>
                        <div><dt>Total</dt><dd class="num">${d.total}</dd></div>
                        <div><dt>Recebido</dt><dd class="num">${d.recebido}</dd></div>
                        <div class="comp-falta"><dt>Falta pagar</dt><dd class="num">${d.falta}</dd></div>
                    </dl>
                    ${d.pix ? html`<p class="comp-pix">Para pagar o restante: PIX ${d.pix}</p>` : ""}
                </section>
                ${d.aluguel ? html`
                    <section class="comp-pagamento comp-aluguel-resumo">
                        <p class="comp-rotulo">Aluguel de caixas</p>
                        <dl>
                            <div><dt>Aluguel até hoje</dt><dd class="num">${d.aluguel.total}</dd></div>
                            <div><dt>Recebido</dt><dd class="num">${d.aluguel.recebido}</dd></div>
                            <div class="comp-falta"><dt>Falta receber</dt><dd class="num">${d.aluguel.falta}</dd></div>
                        </dl>
                        <p class="comp-pix">${d.aluguel.aParte}</p>
                    </section>` : ""}
                ${d.retirada?.detalhado ? html`
                    <section class="comp-retiradas">
                        <p class="comp-rotulo">Retiradas</p>
                        <table class="comp-carga">
                            <thead><tr>
                                <th scope="col">Data</th>
                                <th scope="col">Variedade</th>
                                <th scope="col" class="comp-col-como">Como foi</th>
                                <th scope="col" class="direita">Mudas</th>
                            </tr></thead>
                            ${d.retirada.grupos.map(g => html`
                                <tbody>${g.linhas.map((l, i) => html`
                                    <tr>
                                        ${i === 0 ? html`<td rowspan="${g.linhas.length}" class="num comp-data">${g.data}${g.obs ? html`<span class="comp-obs">${g.obs}</span>` : ""}</td>` : ""}
                                        <td>${l.produto}${l.comoFoi ? html`<span class="comp-como num">${l.comoFoi}</span>` : ""}</td>
                                        <td class="comp-col-como num">${l.comoFoi}</td>
                                        <td class="direita num">${l.quantidade}</td>
                                    </tr>`)}
                                </tbody>`)}
                        </table>
                        <p class="comp-resumo num">${d.retirada.resumo}</p>
                    </section>` : d.retirada ? html`
                    <section class="comp-retiradas">
                        <p class="comp-rotulo">Retiradas</p>
                        ${d.retirada.linhas.length ? html`
                            <table>
                                <thead><tr><th scope="col">Data</th><th scope="col" class="direita">Mudas</th><th scope="col">Observação</th></tr></thead>
                                <tbody>${d.retirada.linhas.map(l => html`<tr><td class="num">${l.data}</td><td class="direita num">${l.quantidade}</td><td>${l.obs}</td></tr>`)}</tbody>
                            </table>` : ""}
                        <p class="comp-resumo num">${d.retirada.resumo}</p>
                    </section>` : ""}
                ${d.aluguel?.linhas.length ? html`
                    <section class="comp-aluguel">
                        <p class="comp-rotulo">Caixas emprestadas</p>
                        <p class="comp-nota">${d.aluguel.nota}</p>
                        <table>
                            <thead><tr>
                                <th scope="col">Saída</th>
                                <th scope="col">Caixas</th>
                                <th scope="col" class="direita">${d.aluguel.rotuloDias}</th>
                                <th scope="col" class="direita">Aluguel</th>
                            </tr></thead>
                            <tbody>${d.aluguel.linhas.map(l => html`
                                <tr>
                                    <td class="num">${l.saida}${l.volta ? html`<span class="comp-obs">${l.volta}</span>` : ""}</td>
                                    <td class="num">${l.caixas}</td>
                                    <td class="direita num">${l.dias}</td>
                                    <td class="direita num">${l.valor}</td>
                                </tr>`)}
                            </tbody>
                            <tfoot><tr>
                                <th scope="row">Total</th>
                                <td class="num">${d.aluguel.totalCaixas}</td>
                                <td></td>
                                <td class="direita num">${d.aluguel.total}</td>
                            </tr></tfoot>
                        </table>
                        <p class="comp-resumo num">${d.aluguel.resumo}</p>
                    </section>` : ""}
            </div>

            <div class="comp-fim">
                <div class="comp-assinaturas">
                    <div><p class="comp-assina-nome">${d.viveiro.nome}</p><p>Assinatura de quem vendeu</p></div>
                    <div><p class="comp-assina-nome">${d.cliente.nome}</p><p>Assinatura de quem comprou</p></div>
                </div>

                <footer class="comp-rodape">
                    <p><strong>Comprovante de venda</strong></p>
                    <p class="num">Gerado pelo app Viveiro Café em ${d.emitido.data}, às ${d.emitido.hora}.</p>
                </footer>
            </div>
        </article>`;
}

// ---------- PDF (folha A4, em pontos: 595 × 842) ----------

const COR = { tinta: [30, 18, 6], cinza: [92, 79, 63], verde: [63, 95, 34], linha: [191, 180, 163] };

export function desenharPdf(JsPDF, d, { compactar = true } = {}) {
    const doc = new JsPDF({ unit: "pt", format: "a4", compress: compactar });
    doc.setProperties({ title: `Comprovante de venda ${d.codigo}`, subject: `Venda para ${d.cliente.nome}`, creator: "Viveiro Café" });

    const LARG = doc.internal.pageSize.getWidth();
    const ALT = doc.internal.pageSize.getHeight();
    const M = 48;
    const UTIL = LARG - 2 * M;
    const DIR = LARG - M;
    const FUNDO = ALT - M;
    const COL = (UTIL - 24) / 2;
    const X2 = M + COL + 24;
    let y = M;

    const fonte = (estilo = "normal", tam = 10.5, cor = COR.tinta, familia = "helvetica") => {
        doc.setFont(familia, estilo);
        doc.setFontSize(tam);
        doc.setTextColor(...cor);
    };
    const escrever = (t, x, yy, opc) => doc.text(String(t), x, yy, opc);
    const quebrar = (t, larg) => doc.splitTextToSize(String(t), larg);
    const traco = (x1, yy, x2, cor = COR.linha, esp = 0.75) => {
        doc.setDrawColor(...cor);
        doc.setLineWidth(esp);
        doc.line(x1, yy, x2, yy);
    };
    const novaPagina = () => {
        doc.addPage();
        fonte("normal", 9, COR.cinza);
        escrever(`Comprovante de venda Nº ${d.codigo} (continuação)`, M, M + 8);
        y = M + 26;
    };
    // vira a página se o próximo pedaço não cabe; devolve true se virou
    const garantir = h => {
        if (y + h <= FUNDO) return false;
        novaPagina();
        return true;
    };

    // ----- cabeçalho: viveiro à esquerda, título à direita -----
    const largEsq = UTIL - 210;
    fonte("bold", 19, COR.tinta, "times");
    let ye = y + 15;
    quebrar(d.viveiro.nome, largEsq).forEach((l, i) => { if (i) ye += 21; escrever(l, M, ye); });
    fonte("normal", 9.5, COR.cinza);
    d.viveiro.linhas.forEach(l => quebrar(l, largEsq).forEach(p => { ye += 14; escrever(p, M, ye); }));
    fonte("bold", 17, COR.verde, "times");
    escrever("Comprovante de venda", DIR, y + 15, { align: "right" });
    fonte("bold", 11, COR.tinta);
    escrever(`Nº ${d.codigo}`, DIR, y + 32, { align: "right" });
    fonte("normal", 9.5, COR.cinza);
    escrever(`Emitido em ${d.emitido.data}`, DIR, y + 46, { align: "right" });
    y = Math.max(ye, y + 46) + 12;
    traco(M, y, DIR, COR.verde, 1.5);
    y += 20;

    // ----- cliente e venda -----
    let yc = y + 8;
    fonte("bold", 9.5, COR.cinza);
    escrever("Cliente", M, yc);
    fonte("bold", 12.5, COR.tinta);
    quebrar(d.cliente.nome, COL).forEach(l => { yc += 17; escrever(l, M, yc); });
    fonte("normal", 10.5, COR.tinta);
    d.cliente.linhas.forEach(l => quebrar(l, COL).forEach(p => { yc += 15; escrever(p, M, yc); }));
    let yv = y + 8;
    const linhasVenda = [["Data da venda", d.dataVenda], ["Pagamento", d.pagamento], ["Retirada", d.retirada?.curto]].filter(x => x[1]);
    linhasVenda.forEach(([rotulo, valor], i) => {
        if (i) yv += 16;
        fonte("normal", 10.5, COR.cinza);
        escrever(rotulo, X2, yv);
        fonte("bold", 10.5, COR.tinta);
        escrever(valor, X2 + 88, yv);
    });
    y = Math.max(yc, yv) + 24;

    // ----- mudas vendidas -----
    const xQtd = M + UTIL * 0.6;
    const xPreco = M + UTIL * 0.8;
    const largProduto = xQtd - M - 66;
    const cabecalhoItens = () => {
        fonte("bold", 9.5, COR.tinta);
        escrever("Variedade", M, y + 10);
        escrever("Quantidade", xQtd, y + 10, { align: "right" });
        escrever("Preço por muda", xPreco, y + 10, { align: "right" });
        escrever("Valor", DIR, y + 10, { align: "right" });
        y += 16;
        traco(M, y, DIR, COR.tinta, 1);
    };
    garantir(60);
    fonte("bold", 9.5, COR.cinza);
    escrever("Mudas vendidas", M, y + 8);
    y += 16;
    cabecalhoItens();
    d.itens.forEach(item => {
        fonte("normal", 11, COR.tinta);
        const linhas = quebrar(item.produto, largProduto);
        const h = linhas.length * 14 + 10;
        if (garantir(h)) cabecalhoItens();
        fonte("normal", 11, COR.tinta);
        linhas.forEach((l, i) => escrever(l, M, y + 15 + i * 14));
        escrever(item.quantidade, xQtd, y + 15, { align: "right" });
        escrever(item.preco, xPreco, y + 15, { align: "right" });
        escrever(item.valor, DIR, y + 15, { align: "right" });
        y += h;
        traco(M, y, DIR);
    });
    garantir(30);
    fonte("bold", 11, COR.tinta);
    escrever("Total da venda", xPreco, y + 19, { align: "right" });
    fonte("bold", 14, COR.tinta, "times");
    escrever(d.total, DIR, y + 19, { align: "right" });
    y += 38;

    // ----- pagamento (e o aluguel das caixas ao lado, à parte) -----
    // um quadro com duas linhas e o "falta" em destaque; embaixo, um texto curto
    const desenharQuadro = (x, larg, y0, desenhar, { titulo, linhas, destaque, depois }) => {
        const t = (...a) => { if (desenhar) escrever(...a); };
        let yy = y0;
        fonte("bold", 9.5, COR.cinza);
        t(titulo, x, yy + 8);
        yy += 16;
        const topoCaixa = yy;
        fonte("normal", 10.5, COR.tinta);
        linhas.forEach(([rotulo, valor], i) => {
            yy += i ? 17 : 18;
            t(rotulo, x + 12, yy);
            t(valor, x + larg - 12, yy, { align: "right" });
        });
        yy += 9;
        if (desenhar) traco(x + 12, yy, x + larg - 12);
        yy += 19;
        fonte("bold", 10.5, COR.tinta);
        t(destaque[0], x + 12, yy);
        fonte("bold", 14, COR.tinta, "times");
        t(destaque[1], x + larg - 12, yy, { align: "right" });
        yy += 12;
        if (desenhar) {
            doc.setDrawColor(...COR.linha);
            doc.setLineWidth(0.75);
            doc.roundedRect(x, topoCaixa, larg, yy - topoCaixa, 4, 4, "S");
        }
        if (depois) {
            fonte("normal", 10, COR.tinta);
            quebrar(depois, larg).forEach(l => { yy += 15; t(l, x, yy); });
        }
        return yy;
    };
    const quadroPagamento = {
        titulo: d.aluguel ? "Pagamento das mudas" : "Pagamento",
        linhas: [["Total", d.total], ["Recebido", d.recebido]],
        destaque: ["Falta pagar", d.falta],
        depois: d.pix ? `Para pagar o restante: PIX ${d.pix}` : ""
    };
    const desenharPagamento = (x, larg, y0, desenhar) => desenharQuadro(x, larg, y0, desenhar, quadroPagamento);
    const quadroAluguel = d.aluguel && {
        titulo: "Aluguel de caixas",
        linhas: [["Aluguel até hoje", d.aluguel.total], ["Recebido", d.aluguel.recebido]],
        destaque: ["Falta receber", d.aluguel.falta],
        depois: d.aluguel.aParte
    };

    // retiradas: em coluna (sem virar página) ou na largura toda (pode virar página entre as linhas)
    const desenharRetiradas = (x, larg, y0, { desenhar = true, paginar = false } = {}) => {
        const r = d.retirada;
        const t = (...a) => { if (desenhar) escrever(...a); };
        let yy = y0;
        const xQtdR = x + 118;
        const xObs = x + 132;
        const largObs = x + larg - xObs;
        const cabecalho = () => {
            fonte("bold", 9.5, COR.tinta);
            t("Data", x, yy + 10);
            t("Mudas", xQtdR, yy + 10, { align: "right" });
            t("Observação", xObs, yy + 10);
            yy += 15;
            if (desenhar) traco(x, yy, x + larg, COR.tinta, 0.75);
        };
        fonte("bold", 9.5, COR.cinza);
        t("Retiradas", x, yy + 8);
        yy += 16;
        if (r.linhas.length) {
            cabecalho();
            r.linhas.forEach(l => {
                fonte("normal", 10, COR.tinta);
                const obs = l.obs ? quebrar(l.obs, largObs) : [""];
                const h = obs.length * 13 + 8;
                if (paginar && yy + h > FUNDO) {
                    novaPagina();
                    yy = y;
                    cabecalho();
                    fonte("normal", 10, COR.tinta);
                }
                t(l.data, x, yy + 13);
                t(l.quantidade, xQtdR, yy + 13, { align: "right" });
                obs.forEach((o, i) => t(o, xObs, yy + 13 + i * 13));
                yy += h;
                if (desenhar) traco(x, yy, x + larg);
            });
        }
        fonte("bold", 10.5, COR.tinta);
        const resumo = quebrar(r.resumo, larg);
        if (paginar && yy + resumo.length * 14 + 6 > FUNDO) { novaPagina(); yy = y; }
        resumo.forEach(l => { yy += 15; t(l, x, yy); });
        return yy;
    };

    // retiradas com o que foi em cada caminhão: na largura toda, um caminhão por bloco
    const desenharCarga = () => {
        const r = d.retirada;
        const xVar = M + 100;
        const xComo = M + 290;
        const larData = xVar - M - 12;
        const larVar = xComo - xVar - 12;
        const larComo = DIR - 56 - xComo;
        const cabecalho = () => {
            fonte("bold", 9.5, COR.tinta);
            escrever("Data", M, y + 10);
            escrever("Variedade", xVar, y + 10);
            escrever("Como foi", xComo, y + 10);
            escrever("Mudas", DIR, y + 10, { align: "right" });
            y += 15;
            traco(M, y, DIR, COR.tinta, 0.75);
        };
        fonte("bold", 9.5, COR.cinza);
        escrever("Retiradas", M, y + 8);
        y += 16;
        cabecalho();
        r.grupos.forEach(g => {
            fonte("normal", 10, COR.tinta);
            const linhas = g.linhas.map(l => ({ ...l, prod: quebrar(l.produto || "", larVar), como: quebrar(l.comoFoi || "", larComo) }));
            const alturas = linhas.map(l => Math.max(l.prod.length, l.como.length, 1) * 13);
            fonte("normal", 9, COR.cinza);
            const obs = g.obs ? quebrar(g.obs, larData) : [];
            const h = Math.max(alturas.reduce((soma, a) => soma + a, 0), 13 + obs.length * 12) + 8;
            if (garantir(h)) cabecalho();
            fonte("normal", 10, COR.tinta);
            escrever(g.data, M, y + 13);
            let yy = y;
            linhas.forEach((l, i) => {
                l.prod.forEach((t, k) => escrever(t, xVar, yy + 13 + k * 13));
                l.como.forEach((t, k) => escrever(t, xComo, yy + 13 + k * 13));
                escrever(l.quantidade, DIR, yy + 13, { align: "right" });
                yy += alturas[i];
            });
            fonte("normal", 9, COR.cinza);
            obs.forEach((t, k) => escrever(t, M, y + 13 + (k + 1) * 12));
            y += h;
            traco(M, y, DIR);
        });
        fonte("bold", 10.5, COR.tinta);
        const resumo = quebrar(r.resumo, UTIL);
        garantir(resumo.length * 15 + 4);
        resumo.forEach(l => { y += 15; escrever(l, M, y); });
    };

    // as caixas que saíram, quantos dias ficaram e o aluguel de cada saída
    const desenharCaixas = (y0, { desenhar = true, paginar = false } = {}) => {
        const a = d.aluguel;
        const t = (...args) => { if (desenhar) escrever(...args); };
        const linha = (...args) => { if (desenhar) traco(...args); };
        const xCx = M + 130;
        const xDias = M + UTIL * 0.72;
        const larData = xCx - M - 10;
        const larCx = xDias - 60 - xCx;
        let yy = y0 + 8;
        fonte("bold", 9.5, COR.cinza);
        t("Caixas emprestadas", M, yy);
        fonte("normal", 9.5, COR.cinza);
        quebrar(a.nota, UTIL).forEach(l => { yy += 13; t(l, M, yy); });
        yy += 7;
        const cabecalho = () => {
            fonte("bold", 9.5, COR.tinta);
            t("Saída", M, yy + 10);
            t("Caixas", xCx, yy + 10);
            t(a.rotuloDias, xDias, yy + 10, { align: "right" });
            t("Aluguel", DIR, yy + 10, { align: "right" });
            yy += 15;
            linha(M, yy, DIR, COR.tinta, 0.75);
        };
        cabecalho();
        a.linhas.forEach(l => {
            fonte("normal", 10, COR.tinta);
            const cx = quebrar(l.caixas, larCx);
            fonte("normal", 9, COR.cinza);
            const volta = l.volta ? quebrar(l.volta, larData) : [];
            const h = Math.max(cx.length * 13, 13 + volta.length * 12) + 8;
            if (paginar && yy + h > FUNDO) { novaPagina(); yy = y; cabecalho(); }
            fonte("normal", 10, COR.tinta);
            t(l.saida, M, yy + 13);
            cx.forEach((c, k) => t(c, xCx, yy + 13 + k * 13));
            t(l.dias, xDias, yy + 13, { align: "right" });
            t(l.valor, DIR, yy + 13, { align: "right" });
            fonte("normal", 9, COR.cinza);
            volta.forEach((v, k) => t(v, M, yy + 13 + (k + 1) * 12));
            yy += h;
            linha(M, yy, DIR);
        });
        if (paginar && yy + 24 > FUNDO) { novaPagina(); yy = y; }
        fonte("bold", 10.5, COR.tinta);
        t("Total", M, yy + 16);
        t(a.totalCaixas, xCx, yy + 16);
        t(a.total, DIR, yy + 16, { align: "right" });
        yy += 20;
        fonte("bold", 10.5, COR.tinta);
        const resumo = quebrar(a.resumo, UTIL);
        if (paginar && yy + resumo.length * 15 + 4 > FUNDO) { novaPagina(); yy = y; }
        resumo.forEach(l => { yy += 15; t(l, M, yy); });
        return yy;
    };

    if (d.retirada?.detalhado) {
        // pagamento das mudas e aluguel das caixas lado a lado; embaixo, os caminhões na largura toda
        const altPag = desenharPagamento(M, COL, y, false) - y;
        const altAlu = quadroAluguel ? desenharQuadro(X2, COL, y, false, quadroAluguel) - y : 0;
        garantir(Math.max(altPag, altAlu));
        const fimPag = desenharPagamento(M, COL, y, true);
        const fimAlu = quadroAluguel ? desenharQuadro(X2, COL, y, true, quadroAluguel) : y;
        y = Math.max(fimPag, fimAlu) + 24;
        garantir(80);
        desenharCarga();
    } else if (d.retirada) {
        const altPag = desenharPagamento(M, COL, y, false) - y;
        const altRet = desenharRetiradas(X2, COL, y, { desenhar: false }) - y;
        if (y + Math.max(altPag, altRet) <= FUNDO - 110) {
            // lado a lado, como no desenho
            const fimPag = desenharPagamento(M, COL, y, true);
            const fimRet = desenharRetiradas(X2, COL, y, { desenhar: true });
            y = Math.max(fimPag, fimRet);
        } else {
            // muitas retiradas: uma seção embaixo da outra, virando a página quando precisar
            garantir(altPag);
            y = desenharPagamento(M, COL, y, true) + 24;
            garantir(60);
            y = desenharRetiradas(M, UTIL, y, { desenhar: true, paginar: true });
        }
    } else {
        garantir(desenharPagamento(M, COL, y, false) - y);
        y = desenharPagamento(M, COL, y, true);
    }

    if (d.aluguel && d.aluguel.linhas.length) {
        // a tabela das caixas não se parte se couber inteira numa página
        y += 22;
        const alt = desenharCaixas(y, { desenhar: false }) - y;
        if (y + alt > FUNDO && M + 26 + alt <= FUNDO) novaPagina();
        else garantir(110);
        y = desenharCaixas(y, { paginar: true });
    }

    // ----- assinaturas e rodapé, sempre no pé da última página -----
    const yRodape = FUNDO - 44;
    const yAssinatura = yRodape - 58;
    if (y + 30 > yAssinatura) novaPagina();
    const primeiraLinha = (t, larg) => {
        const partes = quebrar(t, larg);
        return partes.length > 1 ? partes[0].replace(/\s*\S*$/, "") + "…" : partes[0] || "";
    };
    traco(M, yAssinatura, M + COL, COR.tinta, 0.75);
    traco(X2, yAssinatura, DIR, COR.tinta, 0.75);
    fonte("bold", 9.5, COR.tinta);
    escrever(primeiraLinha(d.viveiro.nome, COL), M, yAssinatura + 13);
    escrever(primeiraLinha(d.cliente.nome, COL), X2, yAssinatura + 13);
    fonte("normal", 9.5, COR.cinza);
    escrever("Assinatura de quem vendeu", M, yAssinatura + 26);
    escrever("Assinatura de quem comprou", X2, yAssinatura + 26);

    traco(M, yRodape, DIR);
    fonte("bold", 9, COR.tinta);
    escrever("Comprovante de venda", M, yRodape + 14);
    fonte("normal", 9, COR.cinza);
    escrever(`Gerado pelo app Viveiro Café em ${d.emitido.data}, às ${d.emitido.hora}.`, M, yRodape + 27);

    const paginas = doc.getNumberOfPages();
    if (paginas > 1) {
        for (let p = 1; p <= paginas; p++) {
            doc.setPage(p);
            fonte("normal", 9, COR.cinza);
            escrever(`Página ${p} de ${paginas}`, DIR, ALT - 24, { align: "right" });
        }
    }
    return doc;
}

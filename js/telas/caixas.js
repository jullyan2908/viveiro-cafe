// Caixas emprestadas aos clientes: a visão no Estoque, os ajustes (tipos de caixa), a devolução,
// o aluguel (por caixa e por dia, separado do valor das mudas) e as linhas de cada caminhão.

import { html, dinheiro, numero, plural, dataCurta, dataLocal, numeroParaCampo, linkWhatsApp, novoId, comparar, ehDataISO } from "../util.js";
import { abrirFolha, campo, mostrarErro, avisar, confirmar, estadoVazio, icone } from "../ui.js";
import { estado, clientesPorId, vendasPorId, configDeCaixas, caixasDoViveiro } from "../estado.js";
import { chaveItem } from "../regras.js";
import {
    tiposAtivos, usaCaixas, nomeTipo, tipoPorId, descricaoPorCabe, situacaoCaixasCliente, aluguelDaVenda, aluguelDoCliente,
    clientesAtrasados, validarTipos, validarCarga, validarDevolucao, validarRecebimentoAluguel, repartirRecebimento,
    mensagemPedirCaixas, ehCarregadaEmCaixa, juntarComE,
    voltouNoMesmoDia, alugueisDoCliente, contaDoAluguel, aluguelEmAbertoDoCliente, validarAluguelCaixas, descricaoCaixas, pagoDoAluguel
} from "../caixas.js";
import { salvarConfigCaixas, registrarDevolucao, apagarDevolucao, receberAluguel, registrarAluguelCaixas, apagarAluguelCaixas } from "../db.js";
import { viveiroAtual } from "./comprovante.js";

const hoje = () => dataLocal();
const dias = n => (n === 0 ? "hoje" : `há ${plural(n, "dia", "dias")}`);

function clienteDaVenda(v) {
    return clientesPorId().get(v.clienteId) || { id: v.clienteId, nome: v.clienteNome || "Cliente removido", devolucoes: [], semCadastro: true };
}

// texto curto da taxa: "R$ 1,00 por caixa por dia" (ou "conforme o tamanho", se cada tipo tem um preço)
function textoTaxa(tipos) {
    const taxas = [...new Set(tipos.map(t => t.aluguelDia))];
    if (!taxas.length) return "";
    return taxas.length === 1 ? `${dinheiro(taxas[0])} por caixa por dia` : "aluguel por dia conforme o tamanho";
}

// ---------- Estoque › Caixas ----------

export function htmlVistaCaixas() {
    const cfg = configDeCaixas();
    if (!usaCaixas(cfg)) {
        return estadoVazio({
            titulo: "Controle das caixas",
            texto: "Cadastre os tipos de caixa (quantas mudas cabem, quantas você tem e o aluguel por dia) para saber onde estão as caixas e quanto de aluguel cada cliente deve.",
            rotulo: "Cadastrar caixas", acao: "caixas:ajustes"
        });
    }
    const e = caixasDoViveiro();
    const comCaixas = e.clientes.filter(x => x.sit.comCliente > 0);
    const pct = e.total > 0 ? Math.max(0, Math.min(100, (e.noViveiro / e.total) * 100)) : 0;
    const tipos = tiposAtivos(cfg);
    return html`
        <section class="caixas-resumo" aria-label="Caixas no viveiro">
            <p class="caixas-rotulo">Caixas no viveiro</p>
            <p class="caixas-numero"><span class="caixas-grande num">${numero(e.noViveiro)}</span> <span class="muted num">de ${plural(e.total, "caixa", "caixas")}</span></p>
            <div class="barra-dupla" role="img" aria-label="${numero(e.noViveiro)} no viveiro e ${numero(e.fora)} com clientes">
                <span class="no-viveiro" style="width:${pct.toFixed(1)}%"></span><span class="com-clientes" style="width:${(100 - pct).toFixed(1)}%"></span>
            </div>
            <p class="legenda num">
                <span><span class="ponto verde" aria-hidden="true"></span>${numero(e.noViveiro)} no viveiro</span>
                <span><span class="ponto laranja" aria-hidden="true"></span>${e.fora > 0 ? `${numero(e.fora)} com ${plural(comCaixas.length, "cliente", "clientes")}` : "nenhuma com clientes"}</span>
            </p>
            <table class="tabela-simples num">
                <caption class="sr-only">Caixas por tamanho</caption>
                <thead><tr><th scope="col">Tipo</th><th scope="col" class="direita">No viveiro</th><th scope="col" class="direita">Com clientes</th></tr></thead>
                <tbody>${e.tipos.map(t => html`<tr><td>${t.nome}</td><td class="direita forte">${numero(t.noViveiro)}</td><td class="direita">${numero(t.fora)}</td></tr>`)}</tbody>
            </table>
        </section>
        ${e.aluguelFalta > 0 || e.porDia > 0 ? html`
            <section class="cartao-aluguel" aria-label="Aluguel de caixas a receber">
                <p class="caixas-rotulo">Aluguel de caixas a receber</p>
                <p class="cartao-valor num">${dinheiro(e.aluguelFalta)}</p>
                <p class="muted num">${e.porDia > 0 ? `Sobe ${dinheiro(e.porDia)} por dia.` : "Nenhuma caixa contando aluguel agora."}</p>
            </section>` : ""}
        <div class="acoes-lista acao-caixas">
            ${comCaixas.length ? html`<button type="button" class="botao principal largo" data-acao="caixas:devolucao">${icone("desfazer", 20)} Registrar devolução</button>` : ""}
            <button type="button" class="botao secundario largo" data-acao="caixas:alugar">${icone("engradado", 20)} Alugar caixas</button>
        </div>
        <section class="secao-caixas" aria-labelledby="com-clientes-titulo">
            <div class="titulo-com-nota">
                <h3 class="subtitulo" id="com-clientes-titulo">Com clientes</h3>
                ${e.clientes.length > 1 ? html`<span class="muted">as mais antigas primeiro</span>` : ""}
            </div>
            ${e.clientes.length ? html`<ul class="lista">${e.clientes.map(x => linhaClienteComCaixas(x, cfg))}</ul>`
                : html`<p class="muted">Nenhuma caixa com clientes agora.</p>`}
        </section>
        <button type="button" class="linha-botao cartao" data-acao="caixas:ajustes">
            <span>
                <span class="linha-titulo">Ajustes das caixas</span>
                <span class="linha-sub num">${juntarComE(tipos.map((t, i) => (i ? "de " : "Caixas de ") + numero(t.cabe)))}, ${textoTaxa(tipos)}, aviso com ${plural(cfg.avisoDias, "dia", "dias")}</span>
            </span>
            ${icone("direita", 20)}
        </button>`;
}

function linhaClienteComCaixas(x, cfg) {
    const { cliente: c, sit, aluguel } = x;
    const atrasada = sit.maisAntiga && sit.maisAntiga.dias > cfg.avisoDias;
    const quando = sit.comCliente > 0 && sit.maisAntiga ? (atrasada ? html`<span class="falta">${dias(sit.maisAntiga.dias)}</span>` : dias(sit.maisAntiga.dias)) : "caixas devolvidas";
    const corpo = html`
        <span class="linha-titulo">${c.nome || "Cliente sem nome"}</span>
        <span class="linha-sub num">${quando}${aluguel.falta > 0 ? `, aluguel ${dinheiro(aluguel.falta)}` : ""}</span>`;
    return html`
        <li class="linha">
            ${c.semCadastro ? html`<div class="linha-corpo estatico">${corpo}</div>` : html`<button type="button" class="linha-corpo" data-acao="cliente:abrir" data-id="${c.id}">${corpo}</button>`}
            <span class="linha-lado"><span class="linha-valor num grande">${numero(sit.comCliente)}</span><span class="linha-unidade">${sit.comCliente === 1 ? "caixa" : "caixas"}</span></span>
        </li>`;
}

// ---------- Painel ----------

export function alertasCaixas() {
    const cfg = configDeCaixas();
    if (!usaCaixas(cfg)) return [];
    const atrasados = clientesAtrasados(caixasDoViveiro(), cfg.avisoDias);
    if (!atrasados.length) return [];
    if (atrasados.length === 1) {
        const x = atrasados[0];
        return [{ tom: "laranja", texto: `${plural(x.sit.comCliente, "caixa", "caixas")} com ${x.cliente.nome} há ${plural(x.sit.maisAntiga.dias, "dia", "dias")}`, tela: "estoque", filtro: "caixas" }];
    }
    return [{ tom: "laranja", texto: `${numero(atrasados.length)} clientes com caixas há mais de ${plural(cfg.avisoDias, "dia", "dias")}`, tela: "estoque", filtro: "caixas" }];
}

// quanto de aluguel há para receber (0 se ninguém usa caixas)
export function aluguelParaReceber() {
    if (!usaCaixas(configDeCaixas()) && !estado.vendas.some(v => Number(v.aluguelPago) > 0)) return { falta: 0, porDia: 0 };
    const e = caixasDoViveiro();
    return { falta: e.aluguelFalta, porDia: e.porDia };
}

export function cartaoAluguelPainel() {
    const { falta, porDia } = aluguelParaReceber();
    if (falta <= 0 && porDia <= 0) return "";
    return html`
        <button type="button" class="linha-botao cartao cartao-aluguel-painel" data-acao="nav:ir" data-tela="estoque" data-filtro="caixas">
            <span class="linha-sub">Aluguel de caixas a receber</span>
            <span class="cartao-valor num">${dinheiro(falta)}</span>
            <span class="linha-sub num">${porDia > 0 ? `sobe ${dinheiro(porDia)} por dia` : "nenhuma caixa contando aluguel agora"}</span>
            ${icone("direita", 20)}
        </button>`;
}

// ---------- na venda e no cliente ----------

function tabelaAluguel(linhas, avisoDias) {
    return html`
        <table class="tabela-caixas num">
            <caption class="sr-only">Caixas e aluguel por saída</caption>
            <thead><tr><th scope="col">Saída</th><th scope="col" class="direita">Caixas</th><th scope="col" class="direita">Dias</th><th scope="col" class="direita">Aluguel</th></tr></thead>
            <tbody>${linhas.map(l => html`
                <tr class="${l.volta ? "voltou" : ""}">
                    <td>${dataCurta(l.saida)}${l.volta ? html`<small>${voltouNoMesmoDia(l) ? "voltaram no mesmo dia" : `voltaram ${dataCurta(l.volta)}`}</small>` : ""}</td>
                    <td class="direita">${numero(l.caixas)}</td>
                    <td class="direita">${!l.volta && l.dias > avisoDias ? html`<strong class="falta">${numero(l.dias)}</strong>` : (!l.volta && l.dias === 0 ? "hoje" : numero(l.dias))}</td>
                    <td class="direita">${dinheiro(l.valor)}</td>
                </tr>`)}</tbody>
        </table>`;
}

function resumoAluguel({ aluguel, pago, falta }) {
    return html`
        <dl class="resumo-venda">
            <div class="resumo-linha"><dt>Aluguel até hoje</dt><dd class="num">${dinheiro(aluguel)}</dd></div>
            <div class="resumo-linha"><dt>Recebido</dt><dd class="num">${dinheiro(pago)}</dd></div>
            <div class="resumo-linha destaque${falta > 0 ? "" : " tudo"}"><dt>Falta receber</dt><dd class="num">${dinheiro(falta)}</dd></div>
        </dl>`;
}

export function blocoCaixasDaVenda(v) {
    const cliente = clienteDaVenda(v);
    const sit = situacaoCaixasCliente(estado.vendas, cliente, hoje());
    const a = aluguelDaVenda(v, sit);
    if (!a.temCaixas && !(a.pago > 0)) return "";
    const cfg = configDeCaixas();
    const abertas = new Map();
    a.linhas.filter(l => !l.volta).forEach(l => l.porCabe.forEach((n, cabe) => abertas.set(cabe, (abertas.get(cabe) || 0) + n)));
    return html`
        <section class="bloco-caixas" aria-labelledby="caixas-venda-titulo">
            <h3 class="subtitulo" id="caixas-venda-titulo">Caixas e aluguel</h3>
            <p class="dica">Cobrado à parte, fora do valor das mudas.</p>
            ${a.comCliente > 0 ? html`
                <p class="retiradas-numero"><span class="retiradas-grande num">${numero(a.comCliente)}</span> <span class="muted">${a.comCliente === 1 ? "caixa desta venda com o cliente" : "caixas desta venda com o cliente"}</span></p>
                <p class="muted num">${descricaoPorCabe(abertas)}</p>` : a.temCaixas ? html`
                <p class="retiradas-tudo">${icone("check", 20)} Todas as caixas desta venda voltaram.</p>` : ""}
            ${a.linhas.length ? tabelaAluguel(a.linhas, cfg.avisoDias) : ""}
            ${resumoAluguel(a)}
            ${a.porDia > 0 ? html`<p class="muted num">Sobe ${dinheiro(a.porDia)} por dia enquanto as caixas estiverem com o cliente.</p>` : ""}
            ${a.falta > 0 || (a.comCliente > 0 && !cliente.semCadastro) ? html`
                <div class="acoes-lista">
                    ${a.falta > 0 ? html`<button type="button" class="botao secundario largo" data-acao="caixas:receber" data-venda="${v.id}">${icone("moeda", 20)} Receber aluguel</button>` : ""}
                    ${a.comCliente > 0 && !cliente.semCadastro ? html`<button type="button" class="botao secundario largo" data-acao="caixas:devolucao" data-cliente="${cliente.id}">${icone("desfazer", 20)} Registrar devolução</button>` : ""}
                </div>` : ""}
        </section>`;
}

function textoDevolucao(d, cfg) {
    const porCabe = new Map();
    let quebradas = 0;
    d.itens.forEach(i => {
        const cabe = tipoPorId(cfg, i.tipoId)?.cabe || 0;
        porCabe.set(cabe, (porCabe.get(cabe) || 0) + i.caixas);
        quebradas += i.quebradas;
    });
    const total = d.itens.reduce((s, i) => s + i.caixas, 0);
    const partes = [`${plural(total, "caixa voltou", "caixas voltaram")}${porCabe.size > 1 ? ` (${descricaoPorCabe(porCabe)})` : porCabe.has(0) ? "" : ` de ${numero([...porCabe.keys()][0])}`}`];
    if (quebradas) partes.push(plural(quebradas, "quebrada", "quebradas"));
    if (Number(d.recebido) > 0) partes.push(`aluguel de ${dinheiro(d.recebido)} recebido`);
    return partes.join(", ");
}

// cada aluguel só de caixas na ficha: "100 caixas de 54, aluguel R$ 300,00, 40 ainda com o cliente"
function textoAluguelCaixas(a, sit, c) {
    const conta = contaDoAluguel(a, sit, c);
    const total = a.itens.reduce((s, i) => s + i.caixas, 0);
    const partes = [descricaoCaixas(a.itens), `aluguel ${dinheiro(conta.aluguel)}`];
    if (conta.comCliente === 0) partes.push(total === 1 ? "já voltou" : "todas voltaram");
    else if (conta.comCliente < total) partes.push(`${numero(conta.comCliente)} ainda com o cliente`);
    if (conta.pago > 0 && conta.falta <= 0) partes.push("pago");
    return partes.join(", ");
}

export function blocoCaixasDoCliente(c) {
    const sit = situacaoCaixasCliente(estado.vendas, c, hoje());
    const doCliente = estado.vendas.filter(v => v.clienteId === c.id && !v.removido);
    const alug = aluguelDoCliente(doCliente, c, sit);
    const cfg = configDeCaixas();
    const podeAlugar = usaCaixas(cfg) && !c.removido;
    if (!sit.teveCaixas && !sit.devolucoes.length && !(alug.pago > 0) && !podeAlugar) return "";
    const atrasada = sit.maisAntiga && sit.maisAntiga.dias > cfg.avisoDias;
    const zap = sit.comCliente > 0 ? linkWhatsApp(c.telefone, mensagemPedirCaixas(c, sit, { viveiro: viveiroAtual()?.nome || "", falta: alug.falta })) : "";
    const devolucoes = sit.devolucoes.slice().reverse().slice(0, 5);
    const alugueis = sit.alugueis.slice().reverse().slice(0, 5);
    // cliente que nunca levou caixas: só o botão para alugar
    if (!sit.teveCaixas && !sit.devolucoes.length && !(alug.pago > 0)) {
        return html`
            <h3 class="subtitulo">Caixas e aluguel</h3>
            <p class="muted">Nenhuma caixa com o cliente.</p>
            <div class="acoes-lista">
                <button type="button" class="botao secundario largo" data-acao="caixas:alugar" data-cliente="${c.id}">${icone("engradado", 20)} Alugar caixas</button>
            </div>`;
    }
    return html`
        <h3 class="subtitulo">Caixas e aluguel</h3>
        ${sit.comCliente > 0 ? html`
            <p class="retiradas-numero"><span class="retiradas-grande num">${numero(sit.comCliente)}</span> <span class="muted">${sit.comCliente === 1 ? "caixa com o cliente" : "caixas com o cliente"}</span></p>
            <p class="muted num">${descricaoPorCabe(sit.porCabe)}. ${sit.maisAntiga.dias === 0 ? "Saíram hoje." : html`A mais antiga saiu há <strong class="${atrasada ? "falta" : ""}">${plural(sit.maisAntiga.dias, "dia", "dias")}</strong>.`}</p>`
            : html`<p class="muted">Nenhuma caixa com o cliente agora.</p>`}
        ${resumoAluguel(alug)}
        ${sit.porDia > 0 ? html`<p class="muted num">Sobe ${dinheiro(sit.porDia)} por dia.</p>` : ""}
        <div class="acoes-lista">
            ${alug.falta > 0 ? html`<button type="button" class="botao secundario largo" data-acao="caixas:receber" data-cliente="${c.id}">${icone("moeda", 20)} Receber aluguel</button>` : ""}
            ${sit.comCliente > 0 ? html`<button type="button" class="botao secundario largo" data-acao="caixas:devolucao" data-cliente="${c.id}">${icone("desfazer", 20)} Registrar devolução</button>` : ""}
            ${zap ? html`<a class="botao secundario largo" href="${zap}" target="_blank" rel="noopener">${icone("conversa", 20)} Pedir as caixas no WhatsApp</a>` : ""}
            ${podeAlugar ? html`<button type="button" class="botao secundario largo" data-acao="caixas:alugar" data-cliente="${c.id}">${icone("engradado", 20)} Alugar caixas</button>` : ""}
        </div>
        ${alugueis.length ? html`
            <p class="rotulo-lista">Caixas alugadas</p>
            <ul class="historico">
                ${alugueis.map(a => html`
                    <li>
                        <span class="hist-data num">${dataCurta(a.data)}</span>
                        <span class="hist-desc num">${textoAluguelCaixas(a, sit, c)}${a.obs ? html`<small>${a.obs}</small>` : ""}</span>
                        <button type="button" class="botao-icone perigo" data-acao="caixas:apagar-aluguel" data-cliente="${c.id}" data-aluguel="${a.id}" aria-label="Apagar o aluguel de caixas de ${dataCurta(a.data)}">${icone("lixeira", 20)}</button>
                    </li>`)}
            </ul>` : ""}
        ${devolucoes.length ? html`
            <p class="rotulo-lista">Devoluções</p>
            <ul class="historico">
                ${devolucoes.map(d => html`
                    <li>
                        <span class="hist-data num">${dataCurta(d.data)}</span>
                        <span class="hist-desc num">${textoDevolucao(d, cfg)}${d.obs ? html`<small>${d.obs}</small>` : ""}</span>
                        <button type="button" class="botao-icone perigo" data-acao="caixas:apagar-devolucao" data-cliente="${c.id}" data-devolucao="${d.id}" aria-label="Apagar a devolução de ${dataCurta(d.data)}">${icone("lixeira", 20)}</button>
                    </li>`)}
            </ul>` : ""}`;
}

// ---------- ajustes das caixas (tipos, quantas tenho, aluguel por dia, aviso) ----------

let ajustes = null; // { folha, linhas: [{ chave, id, cabe, total, aluguel }], proxima, tentou, aoSalvar }

export function abrirAjustesCaixas({ aoSalvar = null, motivo = "" } = {}) {
    const cfg = configDeCaixas();
    const e = caixasDoViveiro();
    const totalAtual = new Map(e.tipos.map(t => [t.tipo.id, t.total]));
    const linhas = tiposAtivos(cfg).map((t, i) => ({
        chave: i + 1, id: t.id, cabe: String(t.cabe), total: String(totalAtual.get(t.id) ?? t.total), aluguel: numeroParaCampo(t.aluguelDia, 2)
    }));
    if (!linhas.length) linhas.push({ chave: 1, id: "", cabe: "", total: "", aluguel: "" });
    ajustes = { folha: null, linhas, proxima: linhas.length + 1, tentou: false, aoSalvar, aviso: String(cfg.avisoDias), motivo };
    ajustes.folha = abrirFolha({
        titulo: "Ajustes das caixas",
        classe: "folha-ajustes-caixas",
        corpo: corpoAjustes(),
        rodape: html`<button type="submit" form="form-ajustes-caixas" class="botao principal largo">Salvar ajustes</button>`,
        aoFechar: () => { ajustes = null; }
    });
}

function corpoAjustes() {
    const varios = ajustes.linhas.length > 1;
    return html`
        ${ajustes.motivo ? html`<p class="texto-dialogo">${ajustes.motivo}</p>` : ""}
        <form id="form-ajustes-caixas" data-envio="caixas:ajustes-salvar" novalidate>
            <p class="texto-dialogo">Cada tipo de caixa tem quantas mudas cabem, quantas você tem e o aluguel por dia.</p>
            ${ajustes.linhas.map((l, i) => html`
                <fieldset class="item-venda tipo-caixa" data-chave="${l.chave}">
                    <legend>${l.id && l.cabe ? `Caixa de ${l.cabe}` : "Caixa nova"}</legend>
                    <div class="trio">
                        ${campo({ id: `tipo-${l.chave}-cabe`, rotulo: "Cabem (mudas)", valor: l.cabe, modo: "numeric", placeholder: "Ex.: 54", extra: `autocomplete="off" data-entrada="caixas:ajustes-campo"${i === 0 ? " data-foco" : ""}` })}
                        ${campo({ id: `tipo-${l.chave}-total`, rotulo: "Quantas tenho", valor: l.total, modo: "numeric", placeholder: "Ex.: 300", extra: 'autocomplete="off" data-entrada="caixas:ajustes-campo"' })}
                        ${campo({ id: `tipo-${l.chave}-aluguel`, rotulo: "Aluguel por dia", valor: l.aluguel, modo: "decimal", placeholder: "Ex.: 1,00", extra: 'autocomplete="off" data-entrada="caixas:ajustes-campo"' })}
                    </div>
                    ${varios || l.id ? html`<button type="button" class="botao texto" data-acao="caixas:tirar-tipo" data-chave="${l.chave}">${icone("lixeira", 18)} Tirar este tipo</button>` : ""}
                </fieldset>`)}
            <button type="button" class="botao secundario largo" data-acao="caixas:mais-tipo">${icone("adicionar", 18)} Adicionar tipo de caixa</button>
            <div class="campo campo-aviso">
                <label for="caixas-aviso">Avisar quando as caixas passarem de</label>
                <div class="campo-aviso-linha">
                    <input id="caixas-aviso" type="text" inputmode="numeric" value="${ajustes.aviso}" autocomplete="off" data-entrada="caixas:ajustes-campo" aria-describedby="caixas-aviso-erro">
                    <span>dias com o cliente</span>
                </div>
                <p class="erro-campo" id="caixas-aviso-erro" role="alert"></p>
            </div>
            <p class="dica">O aluguel conta do dia em que a caixa sai até o dia em que volta.</p>
            <p class="erro-campo" id="caixas-ajustes-geral" role="alert"></p>
        </form>`;
}

function lerAjustes() {
    const el = ajustes.folha.el;
    ajustes.linhas.forEach(l => {
        l.cabe = el.querySelector(`#tipo-${l.chave}-cabe`)?.value ?? l.cabe;
        l.total = el.querySelector(`#tipo-${l.chave}-total`)?.value ?? l.total;
        l.aluguel = el.querySelector(`#tipo-${l.chave}-aluguel`)?.value ?? l.aluguel;
    });
    ajustes.aviso = el.querySelector("#caixas-aviso")?.value ?? ajustes.aviso;
}

function conferirAjustes() {
    lerAjustes();
    const cfg = configDeCaixas();
    const e = caixasDoViveiro();
    return validarTipos(ajustes.linhas, {
        atuais: cfg.tipos,
        foraPorTipo: e.foraPorTipo,
        totalAtual: new Map(e.tipos.map(t => [t.tipo.id, t.total])),
        aviso: ajustes.aviso,
        agora: Date.now(),
        novoId
    });
}

function mostrarErrosAjustes(r) {
    const el = ajustes.folha.el;
    ajustes.linhas.forEach((l, i) => {
        const e = r.erros[i] || {};
        mostrarErro(el, `tipo-${l.chave}-cabe`, e.cabe || "");
        mostrarErro(el, `tipo-${l.chave}-total`, e.total || "");
        mostrarErro(el, `tipo-${l.chave}-aluguel`, e.aluguel || "");
    });
    mostrarErro(el, "caixas-aviso", r.erroAviso || "");
    el.querySelector("#caixas-ajustes-geral").textContent = r.erroGeral || "";
}

function redesenharAjustes(focarChave = null) {
    lerAjustes();
    ajustes.folha.definirCorpo(corpoAjustes());
    if (ajustes.tentou) mostrarErrosAjustes(conferirAjustes());
    if (focarChave !== null) ajustes.folha.el.querySelector(`#tipo-${focarChave}-cabe`)?.focus();
}

function salvarAjustes() {
    if (!ajustes) return;
    ajustes.tentou = true;
    const r = conferirAjustes();
    mostrarErrosAjustes(r);
    if (!r.ok) {
        const alvo = ajustes.folha.el.querySelector('[aria-invalid="true"]');
        if (alvo) alvo.focus(); else ajustes.folha.el.querySelector("#caixas-ajustes-geral")?.scrollIntoView({ block: "center" });
        return;
    }
    const aoSalvar = ajustes.aoSalvar;
    salvarConfigCaixas(r.dados);
    ajustes.folha.fechar();
    avisar("Ajustes das caixas salvos");
    if (aoSalvar) aoSalvar(r.dados);
}

// ---------- receber aluguel (de uma venda ou de todas as vendas do cliente) ----------

let recebimento = null; // { vendaId, clienteId, folha }

function aluguelEmAberto({ vendaId = "", clienteId = "" }) {
    if (vendaId) {
        const v = vendasPorId().get(vendaId);
        if (!v || v.removido) return null;
        const c = clienteDaVenda(v);
        const a = aluguelDaVenda(v, situacaoCaixasCliente(estado.vendas, c, hoje()));
        return { nome: c.nome, falta: a.falta, abertas: [{ venda: v, falta: a.falta }] };
    }
    const c = clientesPorId().get(clienteId);
    if (!c) return null;
    const sit = situacaoCaixasCliente(estado.vendas, c, hoje());
    const abertas = aluguelEmAbertoDoCliente(estado.vendas, c, sit);
    return { nome: c.nome, falta: Math.round(abertas.reduce((s, x) => s + x.falta, 0) * 100) / 100, abertas };
}

export function abrirReceberAluguel(alvo) {
    const a = aluguelEmAberto(alvo);
    if (!a || !(a.falta > 0)) { avisar("Não há aluguel de caixas em aberto"); return; }
    const folha = abrirFolha({
        titulo: "Receber aluguel",
        corpo: html`
            <p class="texto-dialogo"><strong>${a.nome}</strong> deve ${dinheiro(a.falta)} de aluguel de caixas.</p>
            <form id="form-aluguel" data-envio="caixas:receber-salvar" novalidate>
                ${campo({ id: "aluguel-valor", rotulo: "Valor recebido agora", valor: numeroParaCampo(a.falta, 2), modo: "decimal", extra: 'autocomplete="off" data-foco', dica: "Já veio com o que falta. Mude se o pagamento for parcial." })}
            </form>`,
        rodape: html`<button type="submit" form="form-aluguel" class="botao principal largo">Registrar recebimento</button>`,
        aoFechar: () => { recebimento = null; }
    });
    recebimento = { ...alvo, folha };
    const campoValor = folha.el.querySelector("#aluguel-valor");
    requestAnimationFrame(() => campoValor.select());
}

function salvarRecebimentoAluguel() {
    if (!recebimento) return;
    const a = aluguelEmAberto(recebimento);
    const el = recebimento.folha.el;
    const r = validarRecebimentoAluguel(el.querySelector("#aluguel-valor").value, a ? a.falta : 0);
    if (r.erro) {
        mostrarErro(el, "aluguel-valor", r.erro);
        el.querySelector("#aluguel-valor").focus();
        return;
    }
    receberAluguel(repartirRecebimento(r.valor, a.abertas));
    recebimento.folha.fechar();
    avisar(r.quitou ? "Aluguel quitado" : `Aluguel recebido: ${dinheiro(r.valor)}`);
}

// ---------- alugar só as caixas (sem mudas) ----------

let alugar = null; // { clienteId, fixo, folha, tentou }

const clientesParaAlugar = () => estado.clientes.filter(c => !c.removido).slice().sort((a, b) => comparar(a.nome || "", b.nome || ""));
const noViveiroPorTipo = () => new Map(caixasDoViveiro().tipos.map(t => [t.tipo.id, t.noViveiro]));

export function abrirAlugarCaixas({ clienteId = "" } = {}) {
    if (!usaCaixas(configDeCaixas())) { abrirAjustesCaixas({ motivo: "Cadastre as caixas antes de alugar." }); return; }
    const c = clienteId ? clientesPorId().get(clienteId) : null;
    const fixo = !!(c && !c.removido);
    alugar = { clienteId: fixo ? c.id : "", fixo, folha: null, tentou: false };
    alugar.folha = abrirFolha({
        titulo: "Alugar caixas",
        classe: "folha-alugar",
        corpo: corpoAlugar(),
        rodape: html`<button type="submit" form="form-alugar" class="botao principal largo">${icone("engradado", 20)} Registrar aluguel</button>`,
        aoFechar: () => { alugar = null; },
        aoAtualizar: () => atualizarAlugar()
    });
    atualizarAlugar();
}

function corpoAlugar() {
    const cfg = configDeCaixas();
    const noViveiro = noViveiroPorTipo();
    const c = alugar.clienteId ? clientesPorId().get(alugar.clienteId) : null;
    return html`
        <form id="form-alugar" data-envio="alugar:salvar" novalidate>
            ${alugar.fixo ? html`<p class="texto-dialogo"><strong>${c?.nome || ""}</strong></p>` : html`
                <div class="campo">
                    <label for="alugar-cliente">Cliente</label>
                    <select id="alugar-cliente" data-mudanca="alugar:cliente" data-foco aria-describedby="alugar-cliente-erro">
                        <option value="">Escolher cliente</option>
                        ${clientesParaAlugar().map(x => html`<option value="${x.id}">${x.nome}</option>`)}
                    </select>
                    <p class="erro-campo" id="alugar-cliente-erro" role="alert"></p>
                </div>`}
            <fieldset class="grupo-campos">
                <legend>Quantas caixas vão</legend>
                <div class="par">
                    ${tiposAtivos(cfg).map((t, i) => campo({
                        id: `alugar-${t.id}`, rotulo: `Caixas de ${numero(t.cabe)}`, modo: "numeric", placeholder: "0",
                        dica: `${numero(noViveiro.get(t.id) ?? 0)} no viveiro`,
                        extra: `autocomplete="off" data-entrada="alugar:ao-vivo" data-tipo="${t.id}"${i === 0 && alugar.fixo ? " data-foco" : ""}`
                    }))}
                </div>
                <p class="dica">Só as caixas, sem mudas. O aluguel é o mesmo das caixas que vão com mudas.</p>
            </fieldset>
            ${campo({ id: "alugar-data", rotulo: "Data", tipo: "date", valor: dataLocal(), extra: 'data-mudanca="alugar:ao-vivo" data-entrada="alugar:ao-vivo"' })}
            ${campo({ id: "alugar-obs", rotulo: "Observação (opcional)", placeholder: "Ex.: placa do caminhão", extra: 'autocomplete="off" maxlength="120"' })}
            <p class="erro-campo" id="alugar-geral" role="alert"></p>
            <div id="alugar-resumo" aria-live="polite"></div>
        </form>`;
}

function lerAlugar(id = "novo") {
    const el = alugar.folha.el;
    const quantidades = {};
    el.querySelectorAll("#form-alugar [data-tipo]").forEach(i => { quantidades[i.dataset.tipo] = i.value; });
    const c = alugar.clienteId ? clientesPorId().get(alugar.clienteId) : null;
    return validarAluguelCaixas(
        { quantidades, data: el.querySelector("#alugar-data")?.value || "", obs: el.querySelector("#alugar-obs")?.value || "" },
        { cliente: c || null, tipos: tiposAtivos(configDeCaixas()), noViveiro: noViveiroPorTipo(), vendas: estado.vendas, hoje: hoje(), id, agora: Date.now() });
}

function atualizarAlugar() {
    if (!alugar) return;
    const r = lerAlugar();
    const el = alugar.folha.el;
    const area = el.querySelector("#alugar-resumo");
    if (area) {
        const noViveiro = noViveiroPorTipo();
        const data = el.querySelector("#alugar-data")?.value || "";
        area.innerHTML = String(r.caixas > 0 ? html`
            <dl class="resumo-venda">
                ${r.antes ? html`<div class="resumo-linha"><dt>Caixas com o cliente</dt><dd class="num"><span class="resumo-de">${numero(r.antes.comCliente)} →</span> ${numero(r.depois.comCliente)}</dd></div>` : ""}
                ${r.aluguel.itens.map((i, k) => {
                    const antes = noViveiro.get(i.tipoId) || 0;
                    return html`<div class="resumo-linha${k === 0 && r.antes ? " separa" : ""}"><dt>No viveiro, caixas de ${numero(i.cabe)}</dt><dd class="num"><span class="resumo-de">${numero(antes)} →</span> ${numero(antes - i.caixas)}</dd></div>`;
                })}
            </dl>
            <p class="muted num">${r.caixas === 1 ? "A caixa conta" : `As ${numero(r.caixas)} caixas contam`} aluguel a partir de ${ehDataISO(data) ? dataCurta(data) : "hoje"}${r.porDia > 0 ? `, no mínimo 1 diária: ${dinheiro(r.porDia)} por dia` : ""}.</p>` : "");
    }
    if (alugar.tentou) mostrarErrosAlugar(r);
}

function mostrarErrosAlugar(r) {
    const el = alugar.folha.el;
    if (!alugar.fixo) mostrarErro(el, "alugar-cliente", r.erros.cliente);
    el.querySelectorAll("#form-alugar [data-tipo]").forEach(i => mostrarErro(el, i.id, r.erros.tipos[i.dataset.tipo] || ""));
    mostrarErro(el, "alugar-data", r.erros.data);
    const geral = el.querySelector("#alugar-geral");
    if (geral) geral.textContent = r.erros.geral || "";
}

function salvarAlugar() {
    if (!alugar) return;
    alugar.tentou = true;
    const r = lerAlugar(novoId());
    mostrarErrosAlugar(r);
    const el = alugar.folha.el;
    if (!r.ok) {
        (el.querySelector('[aria-invalid="true"]') || el.querySelector("#alugar-geral"))?.focus?.();
        return;
    }
    const c = clientesPorId().get(alugar.clienteId);
    if (!c) { alugar.folha.fechar(); return; }
    const novo = r.aluguel;
    registrarAluguelCaixas(c, novo);
    alugar.folha.fechar();
    const clienteId = c.id;
    avisar(`Aluguel registrado: ${plural(r.caixas, "caixa", "caixas")}`, {
        acao: { rotulo: "Desfazer", aoClicar: () => {
            const atual = clientesPorId().get(clienteId);
            if (atual) apagarAluguelCaixas(atual, novo);
        } }
    });
}

async function pedirApagarAluguel(clienteId, aluguelId) {
    const c = clientesPorId().get(clienteId);
    const bruto = (c?.alugueis || []).find(a => a && a.id === aluguelId);
    if (!bruto) return;
    const pago = pagoDoAluguel(c, aluguelId);
    const total = (bruto.itens || []).reduce((s, i) => s + (Number(i.caixas) || 0), 0);
    const ok = await confirmar({
        titulo: "Apagar este aluguel de caixas?",
        texto: `${total === 1 ? "A caixa deixa" : `As ${numero(total)} caixas deixam`} de contar como estando com ${c.nome}, e o aluguel ${total === 1 ? "dela" : "delas"} também.${pago > 0 ? ` O aluguel recebido dele (${dinheiro(pago)}) também sai.` : ""}`,
        rotuloOk: "Apagar aluguel", rotuloCancelar: "Voltar", perigo: true
    });
    if (!ok) return;
    apagarAluguelCaixas(c, bruto, pago);
    avisar("Aluguel de caixas apagado", {
        acao: { rotulo: "Desfazer", aoClicar: () => {
            const atual = clientesPorId().get(clienteId);
            if (atual) registrarAluguelCaixas(atual, bruto, pago);
        } }
    });
}

// ---------- devolução de caixas ----------

let devolucao = null; // { clienteId, folha, tentou, receber }

function clientesComCaixas() {
    return caixasDoViveiro().clientes.filter(x => x.sit.comCliente > 0 && !x.cliente.semCadastro);
}

export function abrirDevolucao({ clienteId = "" } = {}) {
    const lista = clientesComCaixas();
    if (!lista.length) { avisar("Nenhum cliente está com caixas agora"); return; }
    const id = clienteId && lista.some(x => x.cliente.id === clienteId) ? clienteId : (lista.length === 1 ? lista[0].cliente.id : "");
    const fixo = !!clienteId && id === clienteId;
    devolucao = { clienteId: id, fixo, folha: null, tentou: false, receber: false };
    devolucao.folha = abrirFolha({
        titulo: "Devolução de caixas",
        classe: "folha-devolucao",
        corpo: corpoDevolucao(lista),
        rodape: html`<button type="submit" form="form-devolucao" class="botao principal largo">${icone("desfazer", 20)} Registrar devolução</button>`,
        aoFechar: () => { devolucao = null; },
        aoAtualizar: () => atualizarDevolucao()
    });
    atualizarDevolucao();
}

function corpoDevolucao(lista) {
    const c = clientesPorId().get(devolucao.clienteId);
    return html`
        <form id="form-devolucao" data-envio="devolucao:salvar" novalidate>
            ${devolucao.fixo ? html`<p class="texto-dialogo"><strong>${c?.nome || ""}</strong></p>` : html`
                <div class="campo">
                    <label for="devolucao-cliente">Cliente</label>
                    <select id="devolucao-cliente" data-mudanca="devolucao:cliente"${devolucao.clienteId ? "" : " data-foco"}>
                        <option value="">Escolher cliente</option>
                        ${lista.map(x => html`<option value="${x.cliente.id}"${x.cliente.id === devolucao.clienteId ? " selected" : ""}>${x.cliente.nome} (${plural(x.sit.comCliente, "caixa", "caixas")})</option>`)}
                    </select>
                    <p class="erro-campo" id="devolucao-cliente-erro" role="alert"></p>
                </div>`}
            <div id="devolucao-campos">${camposDevolucao()}</div>
        </form>`;
}

function situacaoDoCliente(id) {
    const c = clientesPorId().get(id);
    return c ? { c, sit: situacaoCaixasCliente(estado.vendas, c, hoje()) } : null;
}

function camposDevolucao() {
    const s = devolucao.clienteId ? situacaoDoCliente(devolucao.clienteId) : null;
    if (!s) return html`<p class="muted">Escolha o cliente para ver as caixas que estão com ele.</p>`;
    const { sit } = s;
    const cfg = configDeCaixas();
    const tipos = [...sit.porTipo.keys()].map(id => tipoPorId(cfg, id) || { id, cabe: 0 }).sort((a, b) => b.cabe - a.cabe);
    return html`
        <div class="devolucao-info">
            <p><strong class="num">${plural(sit.comCliente, "caixa", "caixas")}</strong> com o cliente agora</p>
            <ul aria-label="Caixas com o cliente, por dia de saída">
                ${sit.abertas.map(a => html`<li class="num"><span>${dataCurta(a.data)}</span><span>${descricaoPorCabe(a.porCabe)}</span><span class="${a.dias > cfg.avisoDias ? "falta" : ""}">${dias(a.dias)}</span></li>`)}
            </ul>
        </div>
        <fieldset class="grupo-campos">
            <legend class="sr-only">Quantas voltaram</legend>
            <div class="grupo-topo">
                <span class="grupo-titulo" aria-hidden="true">Quantas voltaram</span>
                <button type="button" class="botao texto num" data-acao="devolucao:todas">Todas (${numero(sit.comCliente)})</button>
            </div>
            <div class="par">
                ${tipos.map((t, i) => campo({ id: `dev-${t.id}`, rotulo: `Caixas de ${numero(t.cabe)}`, modo: "numeric", placeholder: "0", extra: `autocomplete="off" data-entrada="devolucao:ao-vivo" data-tipo="${t.id}" data-parte="caixas"${i === 0 && devolucao.fixo ? " data-foco" : ""}` }))}
            </div>
            <p class="dica">Dão baixa nas mais antigas primeiro.</p>
        </fieldset>
        <fieldset class="grupo-campos">
            <legend>Quantas voltaram quebradas (opcional)</legend>
            <div class="par">
                ${tipos.map(t => campo({ id: `devq-${t.id}`, rotulo: `Caixas de ${numero(t.cabe)}`, modo: "numeric", placeholder: "0", extra: `autocomplete="off" data-entrada="devolucao:ao-vivo" data-tipo="${t.id}" data-parte="quebradas"` }))}
            </div>
            <p class="dica">Saem do total de caixas do viveiro.</p>
        </fieldset>
        ${campo({ id: "devolucao-data", rotulo: "Data", tipo: "date", valor: dataLocal(), extra: 'data-mudanca="devolucao:ao-vivo" data-entrada="devolucao:ao-vivo"' })}
        <p class="erro-campo" id="devolucao-geral" role="alert"></p>
        <div id="devolucao-aluguel" aria-live="polite"></div>
        <dl class="resumo-venda" id="devolucao-resumo" aria-live="polite"></dl>`;
}

function lerDevolucao(id = "nova") {
    const s = situacaoDoCliente(devolucao.clienteId);
    if (!s) return null;
    const el = devolucao.folha.el;
    const quantidades = {}, quebradas = {};
    el.querySelectorAll("#devolucao-campos [data-tipo]").forEach(i => {
        (i.dataset.parte === "quebradas" ? quebradas : quantidades)[i.dataset.tipo] = i.value;
    });
    const r = validarDevolucao(
        { quantidades, quebradas, data: el.querySelector("#devolucao-data")?.value || "" },
        { vendas: estado.vendas, cliente: s.c, sit: s.sit, hoje: hoje(), id, agora: Date.now() });
    // o aluguel recebido junto vai para as vendas das caixas que voltaram (sem passar do que falta em cada uma)
    const pagamentos = [];
    r.aluguelPorVenda.forEach((valor, vendaId) => {
        const v = vendasPorId().get(vendaId);
        if (!v) return;
        const falta = aluguelDaVenda(v, r.depois).falta;
        const parte = Math.min(valor, falta);
        if (parte > 0) pagamentos.push({ vendaId, valor: Math.round(parte * 100) / 100 });
    });
    const alugueis = alugueisDoCliente(s.c);
    r.aluguelPorAluguel.forEach((valor, aluguelId) => {
        const a = alugueis.find(x => x.id === aluguelId);
        if (!a) return;
        const parte = Math.min(valor, contaDoAluguel(a, r.depois, s.c).falta);
        if (parte > 0) pagamentos.push({ aluguelId, clienteId: s.c.id, valor: Math.round(parte * 100) / 100 });
    });
    return { ...s, r, pagamentos, aReceber: Math.round(pagamentos.reduce((t, p) => t + p.valor, 0) * 100) / 100 };
}

function atualizarDevolucao() {
    if (!devolucao || !devolucao.clienteId) return;
    const lido = lerDevolucao();
    if (!lido) return;
    const { r, aReceber, sit } = lido;
    const el = devolucao.folha.el;
    const cfg = configDeCaixas();
    const e = caixasDoViveiro();
    const areaAluguel = el.querySelector("#devolucao-aluguel");
    if (areaAluguel) {
        areaAluguel.innerHTML = String(r.linhas.length && r.aluguel > 0 ? html`
            <div class="devolucao-aluguel">
                <p class="rotulo-forte">Aluguel destas caixas</p>
                ${r.linhas.map(l => html`<p class="muted num">${plural(l.caixas, "caixa", "caixas")} de ${dataCurta(l.saida)} × ${voltouNoMesmoDia(l)
                    ? `1 diária (${l.caixas === 1 ? "voltou" : "voltaram"} no mesmo dia)` : plural(l.dias, "dia", "dias")}: ${dinheiro(l.valor)}</p>`)}
                <p class="cartao-valor num">${dinheiro(r.aluguel)}</p>
                ${aReceber > 0 ? html`
                    <label class="marcar">
                        <input type="checkbox" id="devolucao-recebi" data-mudanca="devolucao:recebi"${devolucao.receber ? " checked" : ""}>
                        <span class="num">Recebi esse aluguel agora (${dinheiro(aReceber)})</span>
                    </label>` : ""}
            </div>` : "");
    }
    const tiposDevolvidos = r.devolucao.itens.map(i => i.tipoId);
    const noViveiro = new Map(e.tipos.map(t => [t.tipo.id, t.noViveiro]));
    const resumo = el.querySelector("#devolucao-resumo");
    if (resumo) {
        resumo.innerHTML = String(html`
            <div class="resumo-linha"><dt>Fica com o cliente</dt><dd class="num"><span class="resumo-de">${numero(sit.comCliente)} →</span> ${numero(r.depois.comCliente)}</dd></div>
            <div class="resumo-linha"><dt>A mais antiga</dt><dd class="num pequeno">${r.depois.maisAntiga ? `${dataCurta(r.depois.maisAntiga.data)}, ${dias(r.depois.maisAntiga.dias)}` : "nenhuma"}</dd></div>
            ${r.devolucao.itens.map(i => {
                const t = tipoPorId(cfg, i.tipoId);
                const antes = noViveiro.get(i.tipoId) || 0;
                return html`<div class="resumo-linha${i === r.devolucao.itens[0] ? " separa" : ""}"><dt>No viveiro, caixas de ${numero(t?.cabe)}</dt><dd class="num"><span class="resumo-de">${numero(antes)} →</span> ${numero(antes + i.caixas - i.quebradas)}</dd></div>`;
            })}
            ${sit.porDia > 0 && tiposDevolvidos.length ? html`<div class="resumo-linha"><dt>Aluguel por dia</dt><dd class="num pequeno"><span class="resumo-de">${dinheiro(sit.porDia)} →</span> ${dinheiro(r.depois.porDia)}</dd></div>` : ""}`);
    }
    if (devolucao.tentou) mostrarErrosDevolucao(r);
}

function mostrarErrosDevolucao(r) {
    const el = devolucao.folha.el;
    el.querySelectorAll("#devolucao-campos [data-tipo]").forEach(i => {
        const erros = i.dataset.parte === "quebradas" ? r.erros.quebradas : r.erros.tipos;
        mostrarErro(el, i.id, erros[i.dataset.tipo] || "");
    });
    mostrarErro(el, "devolucao-data", r.erros.data);
    const geral = el.querySelector("#devolucao-geral");
    if (geral) geral.textContent = r.erros.geral || "";
}

function salvarDevolucao() {
    if (!devolucao) return;
    devolucao.tentou = true;
    const el = devolucao.folha.el;
    if (!devolucao.clienteId) {
        mostrarErro(el, "devolucao-cliente", "Escolha o cliente");
        el.querySelector("#devolucao-cliente")?.focus();
        return;
    }
    const lido = lerDevolucao(novoId());
    if (!lido) { devolucao.folha.fechar(); return; }
    const { c, r } = lido;
    mostrarErrosDevolucao(r);
    if (!r.ok) {
        (el.querySelector('#devolucao-campos [aria-invalid="true"]') || el.querySelector("#devolucao-geral"))?.focus?.();
        return;
    }
    const pagamentos = devolucao.receber ? lido.pagamentos : [];
    const recebido = Math.round(pagamentos.reduce((t, p) => t + p.valor, 0) * 100) / 100;
    const nova = { ...r.devolucao, ...(recebido > 0 ? { recebido, pagamentos } : {}) };
    const total = nova.itens.reduce((t, i) => t + i.caixas, 0);
    registrarDevolucao(c, nova, pagamentos);
    devolucao.folha.fechar();
    const clienteId = c.id;
    avisar(`Devolução registrada: ${plural(total, "caixa", "caixas")}`, {
        acao: { rotulo: "Desfazer", aoClicar: () => {
            const atual = clientesPorId().get(clienteId);
            if (atual) apagarDevolucao(atual, nova, pagamentos);
        } }
    });
}

async function pedirApagarDevolucao(clienteId, devolucaoId) {
    const c = clientesPorId().get(clienteId);
    const bruta = (c?.devolucoes || []).find(d => d && d.id === devolucaoId);
    if (!bruta) return;
    const recebido = Number(bruta.recebido) || 0;
    const ok = await confirmar({
        titulo: "Apagar esta devolução?",
        texto: `As caixas voltam a contar como estando com ${c.nome}, e o aluguel delas volta a contar.${recebido > 0 ? ` O aluguel registrado junto (${dinheiro(recebido)}) também é desfeito.` : ""}`,
        rotuloOk: "Apagar devolução", rotuloCancelar: "Voltar", perigo: true
    });
    if (!ok) return;
    // o aluguel recebido junto: de vendas ({ vendaId }) e de aluguéis só de caixas ({ aluguelId, clienteId })
    const pagamentos = (Array.isArray(bruta.pagamentos) ? bruta.pagamentos : [])
        .filter(p => p && Number(p.valor) > 0 && (p.vendaId || p.aluguelId))
        .map(p => (p.vendaId ? { vendaId: p.vendaId, valor: Number(p.valor) } : { aluguelId: p.aluguelId, clienteId: p.clienteId || clienteId, valor: Number(p.valor) }));
    const existentes = () => pagamentos.filter(p => (p.vendaId ? vendasPorId().has(p.vendaId) : clientesPorId().has(p.clienteId)));
    apagarDevolucao(c, bruta, existentes());
    avisar("Devolução apagada", { acao: { rotulo: "Desfazer", aoClicar: () => {
        const atual = clientesPorId().get(clienteId);
        if (atual) registrarDevolucao(atual, bruta, existentes());
    } } });
}

// ---------- o que foi em cada caminhão (Registrar retirada e Nova venda) ----------
// carga = { linhas: [...], soCaixas, produtos: () => [{ chave, produtoId, produto, falta }],
//           extraNoViveiro: Map (caixas da retirada que está sendo corrigida), aoMudar: () => {} }

let linha = null;        // a linha aberta: { carga, indice, forma, chave, caixas, mudas, mudasManual, folha, tentou }
let ultimaForma = "";    // a última escolha (caixa ou a granel) fica para a próxima linha

const tituloLinha = c => (ehCarregadaEmCaixa(c) ? `${plural(Number(c.caixas), "caixa", "caixas")} de ${numero(c.cabe)}` : "A granel");

export function htmlListaCarga(carga) {
    if (!carga.linhas.length) {
        return html`<p class="carga-vazia">${carga.soCaixas
            ? "Nenhuma caixa ainda. Se o cliente levou em caixas, toque em Adicionar caixas."
            : "Nada no caminhão ainda. Toque em Adicionar ao caminhão para dizer o que foi: caixas de cada tamanho e o que foi a granel."}</p>`;
    }
    return html`
        <ul class="lista-carga" aria-label="${carga.soCaixas ? "Caixas que o cliente levou" : "O que foi no caminhão"}">
            ${carga.linhas.map((c, i) => html`
                <li><button type="button" class="linha-carga" data-acao="carga:editar" data-indice="${i}">
                    ${icone(ehCarregadaEmCaixa(c) ? "engradado" : "muda", 20)}
                    <span class="linha-carga-desc"><span class="linha-titulo num">${tituloLinha(c)}</span><span class="linha-sub">${c.produto}</span></span>
                    <span class="linha-lado"><span class="linha-valor num">${numero(c.quantidade)}</span><span class="linha-unidade">mudas</span></span>
                    ${icone("direita", 20)}
                    <span class="sr-only">Mudar ou tirar esta linha</span>
                </button></li>`)}
        </ul>`;
}

// produtos para a linha: o que falta de cada variedade sem contar as outras linhas deste caminhão
function produtosDaLinha(carga, indice) {
    return carga.produtos().map(p => ({
        ...p,
        falta: p.falta - carga.linhas.reduce((s, c, i) => (i !== indice && chaveItem(c) === p.chave ? s + (Number(c.quantidade) || 0) : s), 0)
    }));
}

function noViveiroParaCarga(carga, indice) {
    const m = new Map(caixasDoViveiro().tipos.map(t => [t.tipo.id, t.noViveiro]));
    (carga.extraNoViveiro || new Map()).forEach((n, id) => m.set(id, (m.get(id) || 0) + n));
    carga.linhas.forEach((c, i) => { if (i !== indice && ehCarregadaEmCaixa(c)) m.set(c.tipoId, (m.get(c.tipoId) || 0) - Number(c.caixas)); });
    return m;
}

export function abrirLinhaCarga(carga, indice = null) {
    const existente = indice !== null ? carga.linhas[indice] : null;
    const tipos = tiposAtivos(configDeCaixas());
    const produtos = produtosDaLinha(carga, indice);
    if (!produtos.length) {
        avisar(carga.soCaixas ? "Escolha a variedade e a quantidade da venda antes" : "Não falta sair nenhuma muda desta venda", { tipo: "erro" });
        return;
    }
    if (!existente && !produtos.some(p => p.falta > 0)) {
        avisar("Todas as mudas desta venda já estão no caminhão", { tipo: "erro" });
        return;
    }
    let forma = existente ? (existente.tipoId || "granel") : ultimaForma;
    const formaValida = f => (f === "granel" ? !carga.soCaixas : tipos.some(t => t.id === f));
    if (!formaValida(forma)) forma = tipos[0]?.id || (carga.soCaixas ? "" : "granel");
    const chave = existente ? chaveItem(existente) : (produtos.find(p => p.falta > 0) || produtos[0]).chave;
    // mudas iguais a caixas × quanto cabe: continuam acompanhando as caixas; outro número foi digitado e fica
    const emCaixa = existente && ehCarregadaEmCaixa(existente);
    const cheia = emCaixa && Number(existente.quantidade) === Number(existente.caixas) * Number(existente.cabe);
    linha = {
        carga, indice, forma, chave,
        caixas: emCaixa ? String(existente.caixas) : "",
        mudas: existente ? numero(Number(existente.quantidade) || 0) : "",
        mudasManual: !!existente && !cheia,
        folha: null, tentou: false
    };
    linha.folha = abrirFolha({
        titulo: indice === null ? (carga.soCaixas ? "Adicionar caixas" : "Adicionar ao caminhão") : (carga.soCaixas ? "Mudar caixas" : "Mudar o que foi"),
        classe: "folha-carga",
        corpo: corpoLinha(),
        rodape: html`<button type="submit" form="form-carga" class="botao principal largo">${indice === null ? html`${icone("adicionar", 20)} Adicionar` : "Salvar"}</button>`,
        aoFechar: () => { linha = null; }
    });
    atualizarLinha();
}

const botaoEscolha = ({ acao, valor, titulo, sub, escolhido }) => html`
    <button type="button" class="escolha" data-acao="${acao}" data-valor="${valor}" aria-pressed="${escolhido ? "true" : "false"}">
        <span class="escolha-titulo num">${titulo}</span>${sub ? html`<span class="escolha-sub num">${sub}</span>` : ""}
    </button>`;

function corpoLinha() {
    const { carga, indice, forma, chave } = linha;
    const tipos = tiposAtivos(configDeCaixas());
    const produtos = produtosDaLinha(carga, indice);
    const livres = noViveiroParaCarga(carga, indice);
    const emCaixa = forma && forma !== "granel";
    const opcoesForma = tipos.length + (carga.soCaixas ? 0 : 1);
    return html`
        <form id="form-carga" data-envio="carga:salvar" novalidate>
            <fieldset class="escolher">
                <legend>${carga.soCaixas ? "Tamanho da caixa" : "Como foi"}</legend>
                <div class="escolhas${opcoesForma >= 3 ? " tres" : ""}">
                    ${tipos.map(t => botaoEscolha({ acao: "carga:forma", valor: t.id, titulo: nomeTipo(t), sub: `${numero(Math.max(0, livres.get(t.id) || 0))} no viveiro`, escolhido: forma === t.id }))}
                    ${carga.soCaixas ? "" : botaoEscolha({ acao: "carga:forma", valor: "granel", titulo: "A granel", sub: "sem caixa", escolhido: forma === "granel" })}
                </div>
                <p class="erro-campo" id="carga-forma-erro" role="alert"></p>
            </fieldset>
            ${produtos.length > 1 ? html`
                <fieldset class="escolher">
                    <legend>Variedade</legend>
                    <div class="escolhas">
                        ${produtos.map(p => botaoEscolha({ acao: "carga:produto", valor: p.chave, titulo: p.produto, sub: p.falta > 0 ? `faltam ${numero(p.falta)}` : "já está tudo no caminhão", escolhido: p.chave === chave }))}
                    </div>
                    <p class="erro-campo" id="carga-produto-erro" role="alert"></p>
                </fieldset>` : html`<p class="muted carga-produto">${produtos[0].produto}: ${produtos[0].falta > 0 ? `faltam ${numero(produtos[0].falta)}` : "já está tudo no caminhão"}</p>`}
            <div class="${emCaixa ? "par" : ""}">
                ${emCaixa ? campo({ id: "carga-caixas", rotulo: "Quantas caixas", valor: linha.caixas, modo: "numeric", extra: 'autocomplete="off" data-entrada="carga:caixas" data-foco' }) : ""}
                ${campo({ id: "carga-mudas", rotulo: "Mudas", valor: linha.mudas, modo: "numeric", extra: `autocomplete="off" data-entrada="carga:mudas"${emCaixa ? "" : " data-foco"}` })}
            </div>
            <p class="dica" id="carga-dica" aria-live="polite"></p>
            ${indice !== null ? html`<button type="button" class="botao perigo largo" data-acao="carga:remover">${icone("lixeira", 20)} ${carga.soCaixas ? "Tirar estas caixas" : "Tirar do caminhão"}</button>` : ""}
        </form>`;
}

function lerLinha() {
    const el = linha.folha.el;
    const caixas = el.querySelector("#carga-caixas");
    const mudas = el.querySelector("#carga-mudas");
    if (caixas) linha.caixas = caixas.value;
    if (mudas) linha.mudas = mudas.value;
}

function conferirLinha() {
    const tipos = tiposAtivos(configDeCaixas());
    return validarCarga(
        { forma: linha.forma, chave: linha.chave, caixas: linha.caixas, mudas: linha.mudas },
        { tipos, produtos: produtosDaLinha(linha.carga, linha.indice), noViveiro: noViveiroParaCarga(linha.carga, linha.indice), soCaixas: linha.carga.soCaixas });
}

function atualizarLinha() {
    if (!linha) return;
    lerLinha();
    const el = linha.folha.el;
    const tipo = tiposAtivos(configDeCaixas()).find(t => t.id === linha.forma);
    const r0 = conferirLinha();
    // sem a pessoa mexer nas mudas, elas acompanham o número de caixas
    if (tipo && !linha.mudasManual) {
        const campoMudas = el.querySelector("#carga-mudas");
        const sugestao = r0.mudasSugeridas;
        if (campoMudas) campoMudas.value = sugestao ? numero(sugestao) : "";
        linha.mudas = campoMudas ? campoMudas.value : "";
    }
    const r = conferirLinha();
    const produto = produtosDaLinha(linha.carga, linha.indice).find(p => p.chave === linha.chave);
    const dica = el.querySelector("#carga-dica");
    if (dica) {
        const n = r.mudasSugeridas ? r.mudasSugeridas / tipo?.cabe : 0;
        dica.textContent = tipo
            ? (n ? `${plural(n, "caixa", "caixas")} × ${numero(tipo.cabe)} = ${numero(r.mudasSugeridas)}. Se alguma caixa foi com menos, mude as mudas.` : `Cada caixa leva até ${numero(tipo.cabe)} mudas.`)
            : (produto ? `Faltam ${numero(Math.max(0, produto.falta))} de ${produto.produto}.` : "");
    }
    if (linha.tentou) mostrarErrosLinha(r);
}

function mostrarErrosLinha(r) {
    const el = linha.folha.el;
    const forma = el.querySelector("#carga-forma-erro");
    if (forma) forma.textContent = r.erros.forma || "";
    const prod = el.querySelector("#carga-produto-erro");
    if (prod) prod.textContent = r.erros.produto || "";
    if (el.querySelector("#carga-caixas")) mostrarErro(el, "carga-caixas", r.erros.caixas || "");
    mostrarErro(el, "carga-mudas", r.erros.mudas || "");
}

function redesenharLinha() {
    linha.folha.definirCorpo(corpoLinha());
    const alvo = linha.folha.el.querySelector("[data-foco]");
    if (alvo) alvo.focus({ preventScroll: true });
    atualizarLinha();
}

function salvarLinha() {
    if (!linha) return;
    linha.tentou = true;
    lerLinha();
    const r = conferirLinha();
    mostrarErrosLinha(r);
    if (!r.ok) {
        linha.folha.el.querySelector('[aria-invalid="true"]')?.focus();
        return;
    }
    const { carga, indice } = linha;
    if (indice === null) carga.linhas.push(r.carga); else carga.linhas[indice] = r.carga;
    ultimaForma = linha.forma;
    linha.folha.fechar();
    carga.aoMudar();
}

// o resto (o que ainda não está no caminhão) vai a granel
export function completarAGranel(carga) {
    produtosDaLinha(carga, null).forEach(p => {
        if (p.falta > 0) carga.linhas.push({ tipoId: null, produtoId: p.produtoId ?? null, produto: p.produto, quantidade: p.falta });
    });
    carga.aoMudar();
}

// a linha pronta para gravar (sem campos vazios)
export function linhaParaGravar(c) {
    const base = { produtoId: c.produtoId ?? null, produto: c.produto || "", quantidade: Number(c.quantidade) };
    return ehCarregadaEmCaixa(c)
        ? { tipoId: c.tipoId, cabe: Number(c.cabe), aluguelDia: Number(c.aluguelDia) || 0, ...base, caixas: Number(c.caixas) }
        : { tipoId: null, ...base };
}

let cargaAtual = null;   // o formulário (retirada ou venda) diz qual carga está aberta
export const definirCargaAtual = carga => { cargaAtual = carga; };

export const eventos = {
    cliques: {
        "caixas:ajustes": () => abrirAjustesCaixas(),
        "caixas:mais-tipo": () => {
            if (!ajustes) return;
            lerAjustes();
            const chave = ajustes.proxima++;
            ajustes.linhas.push({ chave, id: "", cabe: "", total: "", aluguel: ajustes.linhas[0]?.aluguel || "" });
            redesenharAjustes(chave);
        },
        "caixas:tirar-tipo": el => {
            if (!ajustes) return;
            lerAjustes();
            const l = ajustes.linhas.find(x => String(x.chave) === el.dataset.chave);
            if (!l) return;
            const fora = l.id ? caixasDoViveiro().foraPorTipo.get(l.id) || 0 : 0;
            if (fora > 0) {
                avisar(`Não dá para tirar: ${plural(fora, "caixa deste tipo está", "caixas deste tipo estão")} com clientes`, { tipo: "erro" });
                return;
            }
            ajustes.linhas = ajustes.linhas.filter(x => x !== l);
            redesenharAjustes();
        },
        "caixas:devolucao": el => abrirDevolucao({ clienteId: el.dataset.cliente || "" }),
        "caixas:receber": el => abrirReceberAluguel({ vendaId: el.dataset.venda || "", clienteId: el.dataset.cliente || "" }),
        "caixas:apagar-devolucao": el => { pedirApagarDevolucao(el.dataset.cliente, el.dataset.devolucao); },
        "caixas:alugar": el => abrirAlugarCaixas({ clienteId: el.dataset.cliente || "" }),
        "caixas:apagar-aluguel": el => { pedirApagarAluguel(el.dataset.cliente, el.dataset.aluguel); },
        "devolucao:todas": () => {
            if (!devolucao) return;
            const s = situacaoDoCliente(devolucao.clienteId);
            if (!s) return;
            s.sit.porTipo.forEach((n, tipoId) => {
                const campoEl = devolucao.folha.el.querySelector(`#dev-${tipoId}`);
                if (campoEl) campoEl.value = numero(n);
            });
            atualizarDevolucao();
        },
        "carga:adicionar": () => { if (cargaAtual) abrirLinhaCarga(cargaAtual); },
        "carga:editar": el => { if (cargaAtual) abrirLinhaCarga(cargaAtual, Number(el.dataset.indice)); },
        "carga:resto-granel": () => { if (cargaAtual) completarAGranel(cargaAtual); },
        "carga:forma": el => {
            if (!linha) return;
            lerLinha();
            if (linha.forma !== el.dataset.valor) {
                linha.forma = el.dataset.valor;
                linha.mudasManual = false;
                if (linha.forma === "granel") linha.mudas = "";
            }
            redesenharLinha();
        },
        "carga:produto": el => {
            if (!linha) return;
            lerLinha();
            linha.chave = el.dataset.valor;
            redesenharLinha();
        },
        "carga:remover": () => {
            if (!linha || linha.indice === null) return;
            const { carga, indice } = linha;
            carga.linhas.splice(indice, 1);
            linha.folha.fechar();
            carga.aoMudar();
        }
    },
    entradas: {
        "caixas:ajustes-campo": () => { if (ajustes?.tentou) mostrarErrosAjustes(conferirAjustes()); },
        "devolucao:ao-vivo": () => atualizarDevolucao(),
        "alugar:ao-vivo": () => atualizarAlugar(),
        "carga:caixas": () => { if (linha) { lerLinha(); atualizarLinha(); } },
        "carga:mudas": () => {
            if (!linha) return;
            lerLinha();
            linha.mudasManual = linha.mudas.trim() !== "";
            atualizarLinha();
        }
    },
    mudancas: {
        "devolucao:cliente": el => {
            if (!devolucao) return;
            devolucao.clienteId = el.value;
            devolucao.receber = false;
            mostrarErro(devolucao.folha.el, "devolucao-cliente", "");
            const area = devolucao.folha.el.querySelector("#devolucao-campos");
            if (area) area.innerHTML = String(camposDevolucao());
            atualizarDevolucao();
        },
        "devolucao:ao-vivo": () => atualizarDevolucao(),
        "devolucao:recebi": el => { if (devolucao) devolucao.receber = el.checked; },
        "alugar:cliente": el => {
            if (!alugar) return;
            alugar.clienteId = el.value;
            mostrarErro(alugar.folha.el, "alugar-cliente", "");
            atualizarAlugar();
        },
        "alugar:ao-vivo": () => atualizarAlugar()
    },
    envios: {
        "caixas:ajustes-salvar": salvarAjustes,
        "caixas:receber-salvar": salvarRecebimentoAluguel,
        "devolucao:salvar": salvarDevolucao,
        "alugar:salvar": salvarAlugar,
        "carga:salvar": salvarLinha
    }
};

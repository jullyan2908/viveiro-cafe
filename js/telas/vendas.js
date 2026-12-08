// Tela de vendas: lista com filtros, detalhes da venda, receber, definir preço, retiradas, cancelar, excluir.

import { html, raw, esc, dinheiro, numero, plural, dataBR, dataCurta, dataLocal, nomeDoMes, numeroParaCampo, linkWhatsApp, novoId } from "../util.js";
import { abrirFolha, campo, mostrarErro, avisar, confirmar, estadoVazio, chip, icone } from "../ui.js";
import { estado, clientesPorId, vendasPorId, vendasVisiveis, estoquePorId, configDeCaixas } from "../estado.js";
import {
    itensDaVenda, totalVenda, pagoVenda, saldoVenda, statusVenda, entregaVenda, quantidadeVenda,
    resumoItens, nomeDoCliente, filtrarVendas, contarPorFiltro, mesesDasVendas, validarRecebimento, validarPrecos,
    mensagemMudasProntas, FILTROS_VENDA,
    situacaoRetiradas, retiradasDaVenda, quantidadeDaRetirada, valorRetirado, validarRetirada,
    mudasQueNaoSairam, chaveItem
} from "../regras.js";
import {
    receberPagamento, definirPrecos, marcarEntrega, cancelarVenda, reativarVenda,
    enviarParaLixeira, restaurarDaLixeira, registrarRetirada, apagarRetirada, substituirRetirada
} from "../db.js";
import { abrirFormVenda } from "./form-venda.js";
import { usaCaixas, cargasDaRetirada, descricaoCargas, ehCarregadaEmCaixa, situacaoCaixasCliente, aluguelDaVenda, juntarComE } from "../caixas.js";
import { blocoCaixasDaVenda, htmlListaCarga, definirCargaAtual, linhaParaGravar } from "./caixas.js";

const POR_PAGINA = 80;
let busca = "";
let situacao = "todas";
let mes = "";
let limite = POR_PAGINA;
let assinaturaMeses = "";

const ROTULO_FILTRO = { todas: "Todas", a_receber: "A receber", sem_preco: "Sem preço", a_entregar: "A entregar", pagas: "Pagas" };

// ---------- peças compartilhadas (a tela de clientes também usa) ----------

export function chipSituacao(v) {
    switch (statusVenda(v)) {
        case "pago": return chip("Pago", "verde");
        case "parcial": return chip("Parcial", "laranja");
        case "reservado": return chip("A receber", "laranja");
        case "sem_preco": return chip("Sem preço", "azul");
        default: return chip("Cancelada", "neutro");
    }
}

export function linhaVenda(v, { mostrarCliente = true } = {}) {
    const st = statusVenda(v);
    const total = totalVenda(v);
    const saldo = saldoVenda(v);
    const entrega = entregaVenda(v);
    const resumo = resumoItens(itensDaVenda(v));
    const nome = nomeDoCliente(v, clientesPorId());
    // venda que está saindo aos poucos: mostra quanto já foi, com uma barrinha
    const sit = st !== "cancelada" && entrega === "pendente" ? situacaoRetiradas(v) : null;
    const saindo = !!sit && sit.retirado > 0;
    const pct = saindo && sit.total > 0 ? Math.min(100, Math.round((sit.retirado / sit.total) * 100)) : 0;
    return html`
        <li class="linha venda${st === "cancelada" ? " cancelada" : ""}">
            <button type="button" class="linha-corpo" data-acao="venda:abrir" data-id="${v.id}">
                <span class="linha-titulo">${mostrarCliente ? nome : resumo}</span>
                ${mostrarCliente ? html`<span class="linha-sub">${resumo}</span>` : ""}
                <span class="linha-meta">
                    ${v.data ? html`<span>${dataCurta(v.data)}</span>` : ""}
                    ${st === "parcial" || st === "reservado" ? html`<span class="falta">falta ${dinheiro(saldo)}</span>` : ""}
                    ${sit && !saindo ? html`<span class="entrega">${icone("caixa", 14)} a entregar${v.retirada ? " em " + dataCurta(v.retirada) : ""}</span>` : ""}
                </span>
                ${saindo ? html`
                    <span class="linha-saindo num">${icone("caixa", 14)} ${numero(sit.retirado)} de ${numero(sit.total)} retiradas</span>
                    <span class="barra-fina" aria-hidden="true"><span style="width:${pct}%"></span></span>` : ""}
            </button>
            <span class="linha-lado">
                ${chipSituacao(v)}
                <span class="linha-valor num">${total === null ? "a definir" : dinheiro(total)}</span>
            </span>
        </li>`;
}

// ---------- a tela ----------

function cabecalhoDaTela() {
    return html`
        <div class="barra-acoes">
            <div class="busca">
                ${icone("buscar", 20)}
                <input type="search" id="vendas-busca" placeholder="Buscar" aria-label="Buscar venda por cliente ou variedade" autocomplete="off" value="${busca}" data-entrada="vendas:buscar">
            </div>
            <button type="button" class="botao principal" data-acao="vendas:nova">${icone("adicionar", 20)} Nova venda</button>
        </div>
        <div class="filtros" role="group" aria-label="Filtrar vendas">
            <span class="contem" id="vendas-filtros"></span>
            <span class="contem" id="vendas-mes-area"></span>
        </div>
        <div id="vendas-lista"></div>`;
}

function desenharFiltros() {
    const contagem = contarPorFiltro(vendasVisiveis());
    document.getElementById("vendas-filtros").innerHTML = String(html`
        ${FILTROS_VENDA.map(f => html`
            <button type="button" class="filtro" data-acao="vendas:filtro" data-filtro="${f}" aria-pressed="${f === situacao ? "true" : "false"}">
                ${ROTULO_FILTRO[f]}${f === "todas" ? "" : html` <span class="contagem">${contagem[f]}</span>`}
            </button>`)}`);

    const meses = mesesDasVendas(estado.vendas);
    const assinatura = meses.join(",") + "|" + mes;
    if (assinatura !== assinaturaMeses) {
        assinaturaMeses = assinatura;
        const area = document.getElementById("vendas-mes-area");
        area.innerHTML = meses.length < 2 ? "" : String(html`
            <select id="vendas-mes" class="filtro-mes${mes ? " ativo" : ""}" aria-label="Filtrar por mês" data-mudanca="vendas:mes">
                <option value="">Todos os meses</option>
                ${meses.map(m => html`<option value="${m}" ${raw(m === mes ? "selected" : "")}>${nomeDoMes(m)}</option>`)}
            </select>`);
    }
}

function desenharLista() {
    const area = document.getElementById("vendas-lista");
    const todas = vendasVisiveis();
    if (!todas.length) {
        area.innerHTML = String(estadoVazio({
            titulo: "Nenhuma venda registrada",
            texto: "Registre a primeira venda para acompanhar o que cada cliente já pagou.",
            rotulo: "Registrar a primeira venda", acao: "vendas:nova"
        }));
        return;
    }
    const lista = filtrarVendas(todas, { situacao, mes, busca, clientesPorId: clientesPorId() });
    if (!lista.length) {
        area.innerHTML = String(estadoVazio({
            titulo: "Nenhuma venda encontrada",
            texto: "Mude a busca ou o filtro para ver outras vendas.",
            rotulo: "Limpar busca e filtros", acao: "vendas:limpar"
        }));
        return;
    }
    const visiveis = lista.slice(0, limite);
    area.innerHTML = String(html`
        <ul class="lista">${visiveis.map(v => linhaVenda(v))}</ul>
        ${lista.length > limite ? html`<button type="button" class="botao secundario largo" data-acao="vendas:mais">Mostrar mais (${numero(lista.length - limite)} restantes)</button>` : ""}`);
}

export const tela = {
    id: "vendas",
    titulo: "Vendas",
    icone: "venda",
    entrar(raizEl) {
        limite = POR_PAGINA;
        assinaturaMeses = "";
        raizEl.innerHTML = String(cabecalhoDaTela());
        desenharFiltros();
        desenharLista();
    },
    atualizar() {
        desenharFiltros();
        desenharLista();
    },
    // outras telas podem abrir a lista já filtrada (ex.: "A entregar" no painel)
    filtrarPor(f) { situacao = f; busca = ""; mes = ""; limite = POR_PAGINA; assinaturaMeses = ""; }
};

// ---------- detalhes da venda ----------

function corpoDaVenda(v) {
    const st = statusVenda(v);
    const total = totalVenda(v);
    const pago = pagoVenda(v);
    const saldo = saldoVenda(v);
    const sit = situacaoRetiradas(v);
    const comRetiradas = retiradasDaVenda(v).length > 0 && sit.retirado > 0;
    const caixas = blocoCaixasDaVenda(v);

    return html`
        <div class="topo-venda">
            ${chipSituacao(v)}
            ${v.data ? html`<span class="muted">${dataBR(v.data)}</span>` : ""}
            ${st === "cancelada" ? "" : html`<button type="button" class="botao texto topo-comprovante" data-acao="comprovante:abrir" data-id="${v.id}">${icone("comprovante", 20)} Comprovante</button>`}
        </div>

        <table class="itens">
            <caption class="sr-only">Mudas desta venda</caption>
            <thead><tr><th scope="col">Muda</th><th scope="col" class="direita">Valor</th></tr></thead>
            <tbody>
                ${itensDaVenda(v).map(i => html`
                    <tr>
                        <td><span class="item-nome">${numero(i.quantidade)} ${i.produto}</span>
                            ${i.valor !== null && i.valor !== undefined && i.quantidade ? html`<span class="item-sub">${dinheiro(i.valor / i.quantidade)} por muda</span>` : ""}</td>
                        <td class="direita num">${i.valor === null || i.valor === undefined ? "a definir" : dinheiro(i.valor)}</td>
                    </tr>`)}
            </tbody>
        </table>

        <dl class="resumo-venda">
            <div class="resumo-linha"><dt>${String(caixas) ? "Total das mudas" : "Total"}</dt><dd class="num">${total === null ? "a definir" : dinheiro(total)}</dd></div>
            <div class="resumo-linha"><dt>${total === null ? "Sinal recebido" : "Já recebido"}</dt><dd class="num">${dinheiro(pago)}</dd></div>
            ${total === null || st === "cancelada" ? "" : html`<div class="resumo-linha destaque"><dt>Falta receber</dt><dd class="num">${dinheiro(saldo)}</dd></div>`}
        </dl>

        ${blocoRetiradas(v)}
        ${caixas}

        <div class="acoes-lista">
            ${st === "cancelada" ? "" : html`<button type="button" class="botao secundario largo" data-acao="venda:editar" data-id="${v.id}">${icone("editar", 20)} Editar venda</button>`}
        </div>

        <div class="zona-cuidado">
            ${st === "cancelada" ? "" : html`<button type="button" class="botao perigo largo" data-acao="venda:cancelar" data-id="${v.id}">${comRetiradas ? "Cancelar venda e devolver ao estoque o que não saiu" : "Cancelar venda e devolver as mudas ao estoque"}</button>`}
            <button type="button" class="botao perigo largo" data-acao="venda:excluir" data-id="${v.id}">${icone("lixeira", 20)} Excluir do histórico</button>
        </div>`;
}

// Seção "Retiradas": quanto já saiu do viveiro, quanto falta e cada caminhão.
function blocoRetiradas(v) {
    const st = statusVenda(v);
    const cancelada = st === "cancelada";
    const entrega = entregaVenda(v);
    const temRetiradas = retiradasDaVenda(v).length > 0;

    // venda de antes do controle de entrega: dá para começar a controlar
    if (entrega === "nao_controlada") {
        return cancelada ? "" : html`
            <div class="bloco-entrega">
                <p>Venda de antes do controle de entrega.</p>
                <button type="button" class="botao texto" data-acao="venda:retirada" data-id="${v.id}">${icone("caixa", 20)} Controlar retiradas</button>
            </div>`;
    }
    // entregue de uma vez, sem retiradas registradas
    if (entrega === "entregue" && !temRetiradas) {
        return html`
            <div class="bloco-entrega feita">
                <p><strong>Entregue</strong>${v.entregueEm ? ` em ${dataBR(dataLocal(new Date(v.entregueEm)))}` : ""}.</p>
                ${cancelada ? "" : html`<button type="button" class="botao texto" data-acao="venda:desfazer-entrega" data-id="${v.id}">Desfazer entrega</button>`}
            </div>`;
    }
    if (cancelada && !temRetiradas) return "";

    const sit = situacaoRetiradas(v);
    const multi = sit.itens.length > 1;
    const pct = sit.total > 0 ? Math.min(100, Math.round((sit.retirado / sit.total) * 100)) : 0;
    const ultima = sit.retiradas[0];
    const cliente = clientesPorId().get(v.clienteId);
    // com retirada: o resumo vai em imagem ou em texto (janela Enviar resumo); sem retirada: o aviso de mudas prontas
    const zap = !cancelada && cliente && !ultima ? linkWhatsApp(cliente.telefone, mensagemMudasProntas(cliente, itensDaVenda(v))) : "";
    const valor = sit.retirado > 0 && sit.falta > 0 && !cancelada ? valorRetirado(v) : null;

    let situacao;
    if (cancelada) {
        situacao = html`<p class="muted">Venda cancelada.${sit.falta > 0 ? ` As ${numero(sit.falta)} que não saíram voltaram para o estoque.` : ""}</p>`;
    } else if (sit.falta === 0) {
        situacao = html`<p class="retiradas-tudo">${icone("check", 20)} Tudo retirado${ultima?.data ? ` em ${dataBR(ultima.data)}` : ""}.</p>`;
    } else {
        situacao = html`
            <p class="retiradas-falta num">Faltam ${numero(sit.falta)} para retirar.</p>
            ${!sit.retirado && v.retirada ? html`<p class="muted">Retirada prevista para ${dataBR(v.retirada)}.</p>` : ""}`;
    }

    return html`
        <section class="retiradas" aria-labelledby="retiradas-titulo">
            <div class="retiradas-topo">
                <h3 class="subtitulo" id="retiradas-titulo">Retiradas</h3>
                ${!cancelada && ultima
                    ? html`<button type="button" class="botao texto" data-acao="venda:resumo" data-id="${v.id}">${icone("compartilhar", 20)} Enviar resumo</button>`
                    : zap ? html`<a class="botao texto" href="${zap}" target="_blank" rel="noopener">${icone("conversa", 20)} Avisar pelo WhatsApp</a>` : ""}
            </div>
            ${sit.retirado > 0 ? html`
                <p class="retiradas-numero"><span class="retiradas-grande num">${numero(sit.retirado)}</span> <span class="muted num">de ${numero(sit.total)} mudas retiradas</span></p>
                <div class="progresso" role="img" aria-label="${pct}% das mudas já foram retiradas"><span style="width:${pct}%"></span></div>` : html`
                <p class="retiradas-nada">Nenhuma muda retirada ainda.</p>`}
            ${multi && sit.retirado > 0 ? html`
                <ul class="retiradas-variedades">
                    ${sit.itens.map(i => html`<li><span>${i.produto}</span><span class="num">${numero(i.retirado)} de ${numero(i.quantidade)}</span></li>`)}
                </ul>` : ""}
            ${situacao}
            ${valor !== null ? html`<p class="muted num">Já levou o equivalente a ${dinheiro(valor)} e pagou ${dinheiro(pagoVenda(v))}.</p>` : ""}
            ${sit.excesso > 0 ? html`<p class="aviso-bloco">Foram registradas ${numero(sit.excesso)} mudas a mais do que a venda. Confira as retiradas.</p>` : ""}
            ${sit.retiradas.length ? html`
                <ul class="lista-retiradas" aria-label="Retiradas registradas">
                    ${sit.retiradas.map(r => linhaRetirada(v, r, { multi, cancelada }))}
                </ul>` : ""}
        </section>`;
}

function linhaRetirada(v, r, { multi, cancelada }) {
    const nomes = new Map(itensDaVenda(v).map(i => [chaveItem(i), i.produto]));
    const itensTexto = r.itens.map(i => `${numero(i.quantidade)} ${i.produto || nomes.get(chaveItem(i)) || ""}`.trim()).join(", ");
    const cargas = cargasDaRetirada(r);
    const comoFoi = cargas.length ? descricaoCargas(cargas) : "";
    const conteudo = html`
        <span class="hist-data num">${dataCurta(r.data)}</span>
        <span class="retirada-desc">${multi ? html`<span class="retirada-itens">${itensTexto}</span>` : ""}${r.obs ? (multi || comoFoi ? html`<small>${r.obs}</small>` : r.obs) : ""}${comoFoi ? html`<small class="retirada-carga num">${comoFoi}</small>` : ""}</span>
        <span class="hist-valor num">${numero(quantidadeDaRetirada(r))}</span>`;
    if (cancelada) return html`<li><div class="linha-retirada">${conteudo}</div></li>`;
    return html`
        <li><button type="button" class="linha-retirada" data-acao="venda:corrigir-retirada" data-id="${v.id}" data-retirada="${r.id}">
            ${conteudo}<span class="sr-only">Corrigir ou apagar esta retirada</span>
        </button></li>`;
}

// Os botões de baixo: o que mais provavelmente falta fazer nesta venda (até dois: dinheiro e retirada).
function acoesDoRodape(v) {
    const st = statusVenda(v);
    if (st === "cancelada") return ["reativar"];
    const acoes = [];
    if (st === "sem_preco") acoes.push("definir-preco");
    else if (st === "reservado" || st === "parcial") acoes.push("receber");
    if (entregaVenda(v) === "pendente") acoes.push("retirada");
    return acoes;
}

function rodapeDaVenda(v) {
    const acoes = acoesDoRodape(v);
    const par = acoes.length > 1;
    return html`${acoes.map(acao => {
        switch (acao) {
            case "reativar": return html`<button type="button" class="botao principal largo" data-acao="venda:reativar" data-id="${v.id}">Reativar venda</button>`;
            case "definir-preco": return par
                ? html`<button type="button" class="botao secundario" data-acao="venda:definir-preco" data-id="${v.id}">Definir preço</button>`
                : html`<button type="button" class="botao principal largo" data-acao="venda:definir-preco" data-id="${v.id}">${icone("etiqueta", 20)} Definir preço</button>`;
            case "receber": return par
                ? html`<button type="button" class="botao secundario" data-acao="venda:receber" data-id="${v.id}">Receber</button>`
                : html`<button type="button" class="botao principal largo" data-acao="venda:receber" data-id="${v.id}">${icone("moeda", 20)} Receber pagamento</button>`;
            case "retirada": {
                // ao lado de "Definir preço" o ícone não cabe numa tela estreita
                const comIcone = !acoes.includes("definir-preco");
                return html`<button type="button" class="botao principal${par ? "" : " largo"}" data-acao="venda:retirada" data-id="${v.id}">${comIcone ? icone("caixa", 20) : ""}Registrar retirada</button>`;
            }
            default: return "";
        }
    })}`;
}

let detalhe = null; // { id, folha }

export function abrirVenda(id) {
    const v = vendasPorId().get(id);
    if (!v || v.removido) return null;
    const folha = abrirFolha({
        titulo: nomeDoCliente(v, clientesPorId()),
        classe: "folha-detalhe",
        corpo: corpoDaVenda(v),
        rodape: rodapeDaVenda(v),
        aoFechar: () => { if (detalhe && detalhe.folha === folha) detalhe = null; },
        aoAtualizar: f => {
            const atual = vendasPorId().get(id);
            if (!atual || atual.removido) { f.fechar(); return; }
            f.definirTitulo(nomeDoCliente(atual, clientesPorId()));
            f.definirCorpo(corpoDaVenda(atual));
            f.definirRodape(rodapeDaVenda(atual));
        }
    });
    detalhe = { id, folha };
    return folha;
}

const vendaDe = el => vendasPorId().get(el.dataset.id);

// ---------- receber pagamento ----------

let receber = null;

function abrirReceber(v) {
    const saldo = saldoVenda(v);
    const folha = abrirFolha({
        titulo: "Receber pagamento",
        corpo: html`
            <p class="texto-dialogo"><strong>${nomeDoCliente(v, clientesPorId())}</strong> deve ${dinheiro(saldo)} de ${dinheiro(totalVenda(v))}.</p>
            <form id="form-receber" data-envio="venda:receber-salvar" novalidate>
                ${campo({ id: "receber-valor", rotulo: "Valor recebido agora", valor: numeroParaCampo(saldo, 2), modo: "decimal", extra: 'autocomplete="off" data-foco', dica: "Já veio com o que falta. Mude se o pagamento for parcial." })}
            </form>`,
        rodape: html`<button type="submit" form="form-receber" class="botao principal largo">Registrar pagamento</button>`,
        aoFechar: () => { receber = null; }
    });
    receber = { id: v.id, folha };
    const campoValor = folha.el.querySelector("#receber-valor");
    requestAnimationFrame(() => campoValor.select());
}

function salvarRecebimento() {
    if (!receber) return;
    const v = vendasPorId().get(receber.id);
    if (!v) return;
    const r = validarRecebimento(receber.folha.el.querySelector("#receber-valor").value, v);
    if (r.erro) {
        mostrarErro(receber.folha.el, "receber-valor", r.erro);
        receber.folha.el.querySelector("#receber-valor").focus();
        return;
    }
    receberPagamento(v, r.valor);
    receber.folha.fechar();
    avisar(r.quitou ? "Pagamento quitado" : "Pagamento registrado");
}

// ---------- definir preço ----------

let precos = null;

function abrirDefinirPrecos(v) {
    const itens = itensDaVenda(v);
    const folha = abrirFolha({
        titulo: "Definir preço",
        corpo: html`
            <p class="texto-dialogo">Quanto você vai cobrar por muda em <strong>${nomeDoCliente(v, clientesPorId())}</strong>?</p>
            <form id="form-precos" data-envio="venda:precos-salvar" novalidate>
                ${itens.map((i, idx) => i.valor !== null && i.valor !== undefined ? "" : campo({
                    id: `preco-${idx}`,
                    rotulo: `${numero(i.quantidade)} ${i.produto}: preço por muda`,
                    modo: "decimal", placeholder: "Ex.: 1,50",
                    extra: `autocomplete="off" data-entrada="venda:precos-ao-vivo"${idx === itens.findIndex(x => x.valor === null || x.valor === undefined) ? " data-foco" : ""}`
                }))}
                <p class="erro-campo" id="precos-geral" role="alert"></p>
                <dl class="resumo-venda" id="precos-resumo" aria-live="polite"></dl>
            </form>`,
        rodape: html`<button type="submit" form="form-precos" class="botao principal largo">Salvar preço</button>`,
        aoFechar: () => { precos = null; }
    });
    precos = { id: v.id, folha };
    atualizarPrecosAoVivo();
}

function lerPrecos() {
    const v = vendasPorId().get(precos.id);
    const digitados = {};
    itensDaVenda(v).forEach((_, idx) => {
        const campoEl = precos.folha.el.querySelector(`#preco-${idx}`);
        if (campoEl) digitados[idx] = campoEl.value;
    });
    return { v, digitados };
}

function atualizarPrecosAoVivo() {
    if (!precos) return;
    const { v, digitados } = lerPrecos();
    const r = validarPrecos(digitados, v);
    const total = r.ok ? r.total : null;
    precos.folha.el.querySelector("#precos-resumo").innerHTML = String(html`
        <div class="resumo-linha"><dt>Total</dt><dd class="num">${total === null ? "a definir" : dinheiro(total)}</dd></div>
        <div class="resumo-linha"><dt>Já recebido</dt><dd class="num">${dinheiro(pagoVenda(v))}</dd></div>`);
}

function salvarPrecos() {
    if (!precos) return;
    const { v, digitados } = lerPrecos();
    const r = validarPrecos(digitados, v);
    const el = precos.folha.el;
    Object.keys(digitados).forEach(idx => mostrarErro(el, `preco-${idx}`, r.erros[idx] || ""));
    el.querySelector("#precos-geral").textContent = r.erroGeral || "";
    if (!r.ok) { el.querySelector('[aria-invalid="true"]')?.focus(); return; }
    definirPrecos(v, r.itens);
    precos.folha.fechar();
    avisar(`Preço definido: ${dinheiro(r.total)}`);
}

// ---------- registrar e corrigir retirada (cada caminhão que leva uma parte) ----------
// Com caixas cadastradas, o caminhão é uma lista: tantas caixas de cada tamanho com cada variedade,
// e o que foi a granel. Sem caixas, é um número de mudas por variedade (como antes).

let retirada = null;   // { id (da venda), retiradaId (ao corrigir), folha, tentou, carga? }

function caixasPorTipo(cargas) {
    const m = new Map();
    cargas.forEach(c => { if (ehCarregadaEmCaixa(c)) m.set(c.tipoId, (m.get(c.tipoId) || 0) + Number(c.caixas)); });
    return m;
}

function abrirRetirada(v, existente = null) {
    const editando = !!existente;
    const sit = situacaoRetiradas(v, { ignorarId: existente?.id });
    const nome = nomeDoCliente(v, clientesPorId());
    const multi = sit.itens.length > 1;
    const campos = sit.itens.filter(i => i.falta > 0);
    if (!campos.length) {
        avisar("Todas as mudas desta venda já saíram");
        return;
    }
    const daRetirada = new Map((existente?.itens || []).map(i => [chaveItem(i), Number(i.quantidade) || 0]));

    let intro;
    if (editando) {
        intro = sit.retirado > 0
            ? html`Retirada de ${dataBR(existente.data)}. As outras retiradas de <strong>${nome}</strong> somam ${numero(sit.retirado)} de ${numero(sit.total)} mudas.`
            : html`Retirada de ${dataBR(existente.data)}. <strong>${nome}</strong> comprou ${numero(sit.total)} mudas.`;
    } else if (multi) {
        intro = sit.retirado > 0
            ? html`<strong>${nome}</strong> já retirou ${numero(sit.retirado)} de ${numero(sit.total)} mudas.`
            : html`<strong>${nome}</strong> comprou ${numero(sit.total)} mudas de ${numero(sit.itens.length)} variedades.`;
    } else {
        intro = sit.retirado > 0
            ? html`<strong>${nome}</strong> comprou ${numero(sit.total)} mudas e já retirou ${numero(sit.retirado)}.`
            : html`<strong>${nome}</strong> comprou ${numero(sit.total)} mudas.`;
    }

    const cargasExistentes = cargasDaRetirada(existente);
    if (usaCaixas(configDeCaixas()) || cargasExistentes.length) {
        abrirRetiradaComCarga(v, existente, { sit, intro, multi, campos, cargasExistentes });
        return;
    }

    const folha = abrirFolha({
        titulo: editando ? "Corrigir retirada" : "Registrar retirada",
        corpo: html`
            <p class="texto-dialogo num">${intro}</p>
            <form id="form-retirada" class="form-retirada" data-envio="venda:retirada-salvar" novalidate>
                ${campos.map((i, idx) => html`
                    <div class="campo-com-botao">
                        ${campo({
                            id: `retirada-qtd-${idx}`,
                            rotulo: multi ? i.produto : "Mudas retiradas agora",
                            valor: daRetirada.get(chaveItem(i)) ? numero(daRetirada.get(chaveItem(i))) : "",
                            modo: "numeric",
                            placeholder: multi ? "" : "Ex.: 4.000",
                            dica: multi ? `Faltam ${numero(i.falta)} de ${numero(i.quantidade)}` : "",
                            extra: `autocomplete="off" data-entrada="venda:retirada-ao-vivo" data-chave="${esc(chaveItem(i))}"${idx === 0 ? " data-foco" : ""}`
                        })}
                        <button type="button" class="botao secundario" data-acao="venda:levou-tudo" data-alvo="retirada-qtd-${idx}" data-falta="${i.falta}">Levou tudo</button>
                    </div>`)}
                ${campo({ id: "retirada-data", rotulo: "Data", tipo: "date", valor: existente?.data || dataLocal() })}
                ${campo({ id: "retirada-obs", rotulo: "Observação (opcional)", valor: existente?.obs || "", placeholder: "Ex.: placa do caminhão, motorista", extra: 'autocomplete="off" maxlength="120"' })}
                <dl class="resumo-venda" id="retirada-resumo" aria-live="polite"></dl>
                ${editando ? html`<button type="button" class="botao perigo largo" data-acao="venda:apagar-retirada">${icone("lixeira", 20)} Apagar esta retirada</button>` : ""}
            </form>`,
        rodape: html`<button type="submit" form="form-retirada" class="botao principal largo">${icone("caixa", 20)} ${editando ? "Salvar retirada" : "Registrar retirada"}</button>`,
        aoFechar: () => { retirada = null; }
    });
    retirada = { id: v.id, retiradaId: existente?.id || null, folha, tentou: false, carga: null };
    atualizarRetiradaAoVivo();
}

function abrirRetiradaComCarga(v, existente, { intro, multi, campos, cargasExistentes }) {
    const editando = !!existente;
    const vendaId = v.id;
    const nomes = new Map(itensDaVenda(v).map(i => [chaveItem(i), i.produto]));
    const carga = {
        // ao corrigir uma retirada antiga (sem caixas), o que foi entra como a granel
        linhas: editando
            ? (cargasExistentes.length
                ? cargasExistentes.map(c => ({ ...c }))
                : existente.itens.map(i => ({ tipoId: null, produtoId: i.produtoId ?? null, produto: i.produto || nomes.get(chaveItem(i)) || "", quantidade: Number(i.quantidade) || 0 })))
            : [],
        soCaixas: false,
        produtos: () => {
            const atual = vendasPorId().get(vendaId) || v;
            return situacaoRetiradas(atual, { ignorarId: existente?.id }).itens
                .map(i => ({ chave: chaveItem(i), produtoId: i.produtoId ?? null, produto: i.produto, falta: i.falta }));
        },
        // as caixas desta retirada (ao corrigir) voltam a contar como livres enquanto ela é refeita
        extraNoViveiro: caixasPorTipo(cargasExistentes),
        aoMudar: () => redesenharCarga()
    };
    const faltas = multi ? `Faltam ${juntarComE(campos.map(i => `${numero(i.falta)} ${i.produto}`))}.` : "";
    const folha = abrirFolha({
        titulo: editando ? "Corrigir retirada" : "Registrar retirada",
        classe: "folha-retirada-carga",
        corpo: html`
            <p class="texto-dialogo num">${intro}</p>
            ${faltas ? html`<p class="muted num faltas-texto">${faltas}</p>` : ""}
            <form id="form-retirada" class="form-retirada" data-envio="venda:retirada-salvar" novalidate>
                <p class="rotulo-grupo" id="carga-titulo">O que foi no caminhão</p>
                <div id="carga-lista">${htmlListaCarga(carga)}</div>
                <p class="erro-campo" id="carga-erro" role="alert"></p>
                <div class="botoes-carga">
                    <button type="button" class="botao secundario largo" data-acao="carga:adicionar" data-foco>${icone("adicionar", 20)} Adicionar ao caminhão</button>
                    <button type="button" class="botao texto" data-acao="carga:resto-granel">Levou o resto a granel</button>
                </div>
                <p class="carga-total num" id="carga-total" aria-live="polite"></p>
                ${campo({ id: "retirada-data", rotulo: "Data", tipo: "date", valor: existente?.data || dataLocal(), extra: 'data-mudanca="venda:retirada-ao-vivo"' })}
                ${campo({ id: "retirada-obs", rotulo: "Observação (opcional)", valor: existente?.obs || "", placeholder: "Ex.: placa do caminhão, motorista", extra: 'autocomplete="off" maxlength="120"' })}
                <div id="retirada-resumo" class="resumo-carga" aria-live="polite"></div>
                ${editando ? html`<button type="button" class="botao perigo largo" data-acao="venda:apagar-retirada">${icone("lixeira", 20)} Apagar esta retirada</button>` : ""}
            </form>`,
        rodape: html`<button type="submit" form="form-retirada" class="botao principal largo">${icone("caixa", 20)} ${editando ? "Salvar retirada" : "Registrar retirada"}</button>`,
        aoFechar: () => { if (retirada && retirada.folha === folha) { retirada = null; definirCargaAtual(null); } }
    });
    retirada = { id: vendaId, retiradaId: existente?.id || null, folha, tentou: false, carga };
    definirCargaAtual(carga);
    atualizarRetiradaAoVivo();
}

function redesenharCarga() {
    if (!retirada?.carga) return;
    const area = retirada.folha.el.querySelector("#carga-lista");
    if (area) area.innerHTML = String(htmlListaCarga(retirada.carga));
    atualizarRetiradaAoVivo();
}

function lerRetirada() {
    const v = vendasPorId().get(retirada.id);
    if (!v) return null;
    const el = retirada.folha.el;
    const quantidades = {};
    if (retirada.carga) {
        retirada.carga.linhas.forEach(c => {
            const k = chaveItem(c);
            quantidades[k] = String((Number(quantidades[k]) || 0) + (Number(c.quantidade) || 0));
        });
    } else {
        el.querySelectorAll("#form-retirada [data-chave]").forEach(campoEl => { quantidades[campoEl.dataset.chave] = campoEl.value; });
    }
    const existente = retirada.retiradaId ? retiradasDaVenda(v).find(r => r.id === retirada.retiradaId) || null : null;
    const r = validarRetirada(v, {
        quantidades,
        data: el.querySelector("#retirada-data").value,
        obs: el.querySelector("#retirada-obs").value,
        editando: retirada.retiradaId ? { id: retirada.retiradaId } : null
    });
    return { v, existente, r };
}

function mostrarErrosRetirada(r) {
    const el = retirada.folha.el;
    if (retirada.carga) {
        let msg = "";
        if (!retirada.carga.linhas.length) msg = "Adicione o que foi no caminhão";
        else {
            const nomes = new Map(r.antes.itens.map(i => [chaveItem(i), i.produto]));
            msg = Object.entries(r.erros.itens).map(([k, m]) => `${nomes.get(k) || "Variedade"}: ${m}`).join(". ");
        }
        const area = el.querySelector("#carga-erro");
        if (area) area.textContent = msg;
    } else {
        el.querySelectorAll("#form-retirada [data-chave]").forEach(campoEl => mostrarErro(el, campoEl.id, r.erros.itens[campoEl.dataset.chave] || ""));
    }
    mostrarErro(el, "retirada-data", r.erros.data);
}

function resumoDaCarga(v, r) {
    const linhas = retirada.carga.linhas;
    const caixas = linhas.reduce((s, c) => s + (ehCarregadaEmCaixa(c) ? Number(c.caixas) : 0), 0);
    const emCaixas = linhas.reduce((s, c) => s + (ehCarregadaEmCaixa(c) ? Number(c.quantidade) : 0), 0);
    const granel = r.soma - emCaixas;
    const total = retirada.folha.el.querySelector("#carga-total");
    if (total) {
        total.innerHTML = !linhas.length ? "" : String(html`Neste caminhão: <strong>${plural(r.soma, "muda", "mudas")}</strong>${
            caixas && granel > 0 ? `, sendo ${numero(emCaixas)} em ${plural(caixas, "caixa", "caixas")} e ${numero(granel)} a granel`
                : caixas ? ` em ${plural(caixas, "caixa", "caixas")}` : " a granel"}.`);
    }
    const multi = r.antes.itens.length > 1;
    const agora = new Map();
    linhas.forEach(c => agora.set(chaveItem(c), (agora.get(chaveItem(c)) || 0) + (Number(c.quantidade) || 0)));
    const tabela = multi ? html`
        <table class="tabela-simples num">
            <caption class="sr-only">Mudas desta retirada por variedade</caption>
            <thead><tr><th scope="col">Variedade</th><th scope="col" class="direita">Agora</th><th scope="col" class="direita">Ainda faltam</th></tr></thead>
            <tbody>
                ${r.antes.itens.map(i => {
                    const q = agora.get(chaveItem(i)) || 0;
                    return html`<tr><td>${i.produto}</td><td class="direita forte">${numero(q)}</td><td class="direita">${numero(Math.max(0, i.falta - q))}</td></tr>`;
                })}
                <tr class="total"><td>Total</td><td class="direita forte">${numero(r.soma)}</td><td class="direita ${r.depois.falta > 0 ? "falta" : ""}">${numero(r.depois.falta)}</td></tr>
            </tbody>
        </table>` : "";

    let blocoCaixas = "";
    if (caixas > 0) {
        const porDia = linhas.reduce((s, c) => s + (ehCarregadaEmCaixa(c) ? Number(c.caixas) * (Number(c.aluguelDia) || 0) : 0), 0);
        const cliente = clientesPorId().get(v.clienteId);
        const comCliente = cliente ? situacaoCaixasCliente(estado.vendas, cliente, dataLocal()).comCliente : 0;
        const antesCaixas = retirada.retiradaId ? null : comCliente;
        const data = retirada.folha.el.querySelector("#retirada-data")?.value || dataLocal();
        blocoCaixas = html`
            <div class="resumo-linha">${antesCaixas === null
                ? html`<dt>Caixas nesta retirada</dt><dd class="num">${numero(caixas)}</dd>`
                : html`<dt>Caixas com o cliente</dt><dd class="num"><span class="resumo-de">${numero(antesCaixas)} →</span> ${numero(antesCaixas + caixas)}</dd>`}</div>
            <p class="muted num">${caixas === 1 ? "A caixa conta" : `As ${numero(caixas)} caixas contam`} aluguel a partir de ${dataCurta(data)}${porDia > 0 ? `, no mínimo 1 diária: ${dinheiro(porDia)} por dia` : ""}.</p>`;
    }
    return html`
        <div class="resumo-venda">
            ${tabela || html`
                <div class="resumo-linha"><dt>${retirada.retiradaId ? "Nas outras retiradas" : "Já retirado"}</dt><dd class="num">${numero(r.antes.retirado)}</dd></div>
                <div class="resumo-linha"><dt>Com esta retirada</dt><dd class="num">${numero(r.depois.retirado)} <span class="resumo-de">de ${numero(r.depois.total)}</span></dd></div>
                ${r.depois.falta > 0
                    ? html`<div class="resumo-linha destaque"><dt>Ainda vão faltar</dt><dd class="num">${numero(r.depois.falta)}</dd></div>`
                    : html`<div class="resumo-linha destaque tudo"><dt>Depois desta</dt><dd>tudo retirado</dd></div>`}`}
            ${blocoCaixas ? html`<div class="separa-caixas">${blocoCaixas}</div>` : ""}
        </div>`;
}

function atualizarRetiradaAoVivo() {
    if (!retirada) return;
    const lido = lerRetirada();
    if (!lido) return;
    const { v, r } = lido;
    if (retirada.carga) {
        retirada.folha.el.querySelector("#retirada-resumo").innerHTML = String(resumoDaCarga(v, r));
        if (retirada.tentou) mostrarErrosRetirada(r);
        return;
    }
    const multi = r.antes.itens.length > 1;
    retirada.folha.el.querySelector("#retirada-resumo").innerHTML = String(html`
        ${multi
            ? html`<div class="resumo-linha"><dt>Nesta retirada</dt><dd class="num">${numero(r.soma)}</dd></div>`
            : html`<div class="resumo-linha"><dt>${retirada.retiradaId ? "Nas outras retiradas" : "Já retirado"}</dt><dd class="num">${numero(r.antes.retirado)}</dd></div>`}
        <div class="resumo-linha"><dt>Com esta retirada</dt><dd class="num">${numero(r.depois.retirado)} <span class="resumo-de">de ${numero(r.depois.total)}</span></dd></div>
        ${r.depois.falta > 0
            ? html`<div class="resumo-linha destaque"><dt>Ainda vão faltar</dt><dd class="num">${numero(r.depois.falta)}</dd></div>`
            : html`<div class="resumo-linha destaque tudo"><dt>Depois desta</dt><dd>tudo retirado</dd></div>`}`);
    if (retirada.tentou) mostrarErrosRetirada(r);
}

function salvarRetirada() {
    if (!retirada) return;
    retirada.tentou = true;
    const lido = lerRetirada();
    if (!lido) { retirada.folha.fechar(); return; }
    const { v, existente, r } = lido;
    if (v.cancelada || v.removido || (retirada.retiradaId && !existente)) {
        avisar(retirada.retiradaId && !existente ? "Essa retirada foi apagada em outro aparelho" : "Esta venda não está mais ativa", { tipo: "erro" });
        retirada.folha.fechar();
        return;
    }
    atualizarRetiradaAoVivo();
    if (!r.ok) {
        const el = retirada.folha.el;
        (el.querySelector('#form-retirada [aria-invalid="true"]') || (retirada.carga ? el.querySelector('[data-acao="carga:adicionar"]') : null))?.focus();
        return;
    }

    const vendaId = v.id;
    const nova = {
        id: existente ? existente.id : novoId(),
        data: r.dados.data,
        itens: r.dados.itens,
        criadoEm: existente && Number(existente.criadoEm) > 0 ? Number(existente.criadoEm) : Date.now(),
        ...(r.dados.obs ? { obs: r.dados.obs } : {}),
        ...(retirada.carga ? { cargas: retirada.carga.linhas.map(linhaParaGravar) } : {})
    };
    retirada.folha.fechar();

    if (existente) {
        substituirRetirada(v, existente, nova);
        avisar("Retirada corrigida", { acao: { rotulo: "Desfazer", aoClicar: () => {
            const atual = vendasPorId().get(vendaId);
            if (atual) substituirRetirada(atual, nova, existente);
        } } });
        return;
    }
    const antes = { entregue: v.entregue, entregueEm: v.entregueEm };
    registrarRetirada(v, nova);
    const caixas = (nova.cargas || []).reduce((s, c) => s + (ehCarregadaEmCaixa(c) ? c.caixas : 0), 0);
    avisar(r.depois.falta === 0 ? "Retirada registrada: tudo retirado" : `Retirada registrada: ${plural(r.soma, "muda", "mudas")}${caixas ? ` em ${plural(caixas, "caixa", "caixas")}` : ""}`, {
        acao: { rotulo: "Desfazer", aoClicar: () => {
            const atual = vendasPorId().get(vendaId);
            if (atual) apagarRetirada(atual, nova, { restaurar: antes });
        } }
    });
}

function apagarRetiradaAberta() {
    if (!retirada?.retiradaId) return;
    const v = vendasPorId().get(retirada.id);
    const existente = v ? retiradasDaVenda(v).find(r => r.id === retirada.retiradaId) : null;
    retirada.folha.fechar();
    if (!existente) return;
    const vendaId = v.id;
    apagarRetirada(v, existente);
    avisar("Retirada apagada", { acao: { rotulo: "Desfazer", aoClicar: () => {
        const atual = vendasPorId().get(vendaId);
        if (atual) registrarRetirada(atual, existente);
    } } });
}

// ---------- cancelar, reativar, excluir ----------

// caixas desta venda que ainda estão com o cliente (e o aluguel em aberto), para avisar antes de cancelar ou excluir
function caixasDaVenda(v) {
    const cliente = clientesPorId().get(v.clienteId) || { id: v.clienteId, devolucoes: [] };
    return aluguelDaVenda(v, situacaoCaixasCliente(estado.vendas, cliente, dataLocal()));
}

async function pedirCancelamento(v) {
    const nome = nomeDoCliente(v, clientesPorId());
    const sit = situacaoRetiradas(v);
    let texto;
    if (retiradasDaVenda(v).length && sit.retirado > 0) {
        const volta = sit.falta === 0 ? "Todas as mudas já saíram do viveiro, então nada volta para o estoque."
            : sit.falta === 1 ? "A muda que ainda não saiu volta para o estoque."
            : `As ${numero(sit.falta)} mudas que ainda não saíram voltam para o estoque.`;
        const foram = sit.retirado === 1 ? `A muda que ${nome} já retirou não volta.` : `As ${numero(sit.retirado)} que ${nome} já retirou não voltam.`;
        const cx = caixasDaVenda(v);
        const caixas = cx.comCliente === 1 ? " A caixa que está com o cliente continua contando aluguel até voltar."
            : cx.comCliente > 1 ? ` As ${numero(cx.comCliente)} caixas que estão com o cliente continuam contando aluguel até voltarem.` : "";
        texto = `${volta} ${foram}${caixas} A venda sai dos totais; ela continua no histórico, e dá para reativar depois.`;
    } else {
        texto = `As ${plural(quantidadeVenda(v), "muda", "mudas")} de ${nome} voltam para o estoque e a venda sai dos totais. Ela continua no histórico, e dá para reativar depois.`;
    }
    const ok = await confirmar({
        titulo: "Cancelar esta venda?",
        texto,
        rotuloOk: "Cancelar venda", rotuloCancelar: "Voltar", perigo: true
    });
    if (!ok) return;
    cancelarVenda(v);
    avisar("Venda cancelada", { acao: { rotulo: "Desfazer", aoClicar: () => reativar(v, "Cancelamento desfeito") } });
}

function reativar(v, mensagem = "Venda reativada") {
    // as mudas saem do estoque de novo: confere se ainda há o suficiente
    const faltas = [];
    mudasQueNaoSairam(v).forEach(i => {
        const p = estoquePorId().get(i.produtoId);
        const disponivel = p && !p.removido ? Number(p.quantidade) || 0 : 0;
        if (disponivel < i.quantidade) faltas.push(`${i.produto} (faltam ${numero(i.quantidade - disponivel)})`);
    });
    if (faltas.length) {
        avisar(`Não há estoque para reativar: ${faltas.join(", ")}`, { tipo: "erro" });
        return false;
    }
    reativarVenda(v);
    avisar(mensagem);
    return true;
}

async function pedirExclusao(v) {
    const nome = nomeDoCliente(v, clientesPorId());
    const pendente = !v.cancelada && entregaVenda(v) === "pendente";
    const ativa = !v.cancelada;
    const cx = caixasDaVenda(v);
    const caixas = cx.comCliente === 1 ? "A caixa desta venda que está com o cliente deixa de ser contada, e o aluguel dela também. "
        : cx.comCliente > 1 ? `As ${numero(cx.comCliente)} caixas desta venda que estão com o cliente deixam de ser contadas, e o aluguel delas também. `
        : cx.falta > 0 ? `O aluguel de caixas em aberto desta venda (${dinheiro(cx.falta)}) deixa de ser contado. ` : "";
    const ok = await confirmar({
        titulo: "Excluir esta venda do histórico?",
        texto: html`A venda de <strong>${nome}</strong> sai da lista e dos totais. ${ativa ? "O estoque não volta: para devolver as mudas, cancele a venda em vez de excluir. " : ""}${pendente ? "Atenção: as mudas ainda não foram entregues. " : ""}${caixas}Fica 30 dias na lixeira, em Mais.`,
        rotuloOk: "Excluir do histórico", rotuloCancelar: "Voltar", perigo: true
    });
    if (!ok) return false;
    enviarParaLixeira("vendas", v.id);
    avisar("Venda excluída do histórico", { acao: { rotulo: "Desfazer", aoClicar: () => restaurarDaLixeira("vendas", v.id) } });
    return true;
}

export const eventos = {
    cliques: {
        "vendas:nova": () => abrirFormVenda(),
        "vendas:filtro": el => { situacao = el.dataset.filtro; limite = POR_PAGINA; desenharFiltros(); desenharLista(); },
        "vendas:limpar": () => {
            busca = ""; situacao = "todas"; mes = ""; limite = POR_PAGINA; assinaturaMeses = "";
            const campoBusca = document.getElementById("vendas-busca");
            if (campoBusca) campoBusca.value = "";
            desenharFiltros(); desenharLista();
        },
        "vendas:mais": () => { limite += POR_PAGINA; desenharLista(); },
        "venda:abrir": el => abrirVenda(el.dataset.id),
        "venda:receber": el => { const v = vendaDe(el); if (v) abrirReceber(v); },
        "venda:definir-preco": el => { const v = vendaDe(el); if (v) abrirDefinirPrecos(v); },
        "venda:editar": el => { const v = vendaDe(el); if (v) abrirFormVenda({ venda: v }); },
        "venda:retirada": el => { const v = vendaDe(el); if (v && !v.cancelada) abrirRetirada(v); },
        "venda:corrigir-retirada": el => {
            const v = vendaDe(el);
            const r = v && !v.cancelada ? retiradasDaVenda(v).find(x => x.id === el.dataset.retirada) : null;
            if (r) abrirRetirada(v, r);
        },
        "venda:apagar-retirada": () => apagarRetiradaAberta(),
        "venda:levou-tudo": el => {
            if (!retirada) return;
            const alvo = retirada.folha.el.querySelector("#" + el.dataset.alvo);
            if (!alvo) return;
            alvo.value = numero(Number(el.dataset.falta) || 0);
            mostrarErro(retirada.folha.el, alvo.id, "");
            atualizarRetiradaAoVivo();
        },
        "venda:desfazer-entrega": el => { const v = vendaDe(el); if (v) { marcarEntrega(v, false); avisar("Entrega desfeita"); } },
        "venda:cancelar": async el => { const v = vendaDe(el); if (v) { await pedirCancelamento(v); } },
        "venda:reativar": el => { const v = vendaDe(el); if (v) reativar(v); },
        "venda:excluir": async el => {
            const v = vendaDe(el);
            if (!v) return;
            const excluiu = await pedirExclusao(v);
            if (excluiu && detalhe && detalhe.id === v.id) detalhe.folha.fechar();
        }
    },
    entradas: {
        "vendas:buscar": el => { busca = el.value; limite = POR_PAGINA; desenharLista(); },
        "venda:precos-ao-vivo": () => atualizarPrecosAoVivo(),
        "venda:retirada-ao-vivo": () => atualizarRetiradaAoVivo()
    },
    mudancas: {
        "vendas:mes": el => { mes = el.value; assinaturaMeses = ""; limite = POR_PAGINA; desenharFiltros(); desenharLista(); },
        "venda:retirada-ao-vivo": () => atualizarRetiradaAoVivo()
    },
    envios: {
        "venda:receber-salvar": salvarRecebimento,
        "venda:precos-salvar": salvarPrecos,
        "venda:retirada-salvar": salvarRetirada
    }
};

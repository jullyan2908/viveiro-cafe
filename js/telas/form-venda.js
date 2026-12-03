// Formulário de venda: novo e editar. Uma venda pode ter várias variedades.

import { html, raw, dinheiro, numero, plural, dataLocal, numeroParaCampo, precoParaCampo, contem, paraInteiro, novoId } from "../util.js";
import { abrirFolha, campo, mostrarErro, avisar, estadoVazio, icone } from "../ui.js";
import { estado, clientesAtivos, clientesPorId, estoqueAtivo, estoquePorId, configDeCaixas } from "../estado.js";
import { validarVenda, itensDaVenda, pagoVenda, retiradasDaVenda, entregaVenda, situacaoRetiradas, chaveItem } from "../regras.js";
import { registrarVenda, editarVenda } from "../db.js";
import { abrirFormCliente } from "./form-cliente.js";
import { usaCaixas, ehCarregadaEmCaixa } from "../caixas.js";
import { htmlListaCarga, definirCargaAtual, linhaParaGravar } from "./caixas.js";

const CHAVE_JA_ENTREGUE = "viveiro_ja_entregue";

let form = null;       // o formulário aberto
let seletor = null;    // a janela de escolher cliente

const idItem = (chave, parte) => `item-${chave}-${parte}`;

function lembrarEntrega() {
    try { return localStorage.getItem(CHAVE_JA_ENTREGUE) === "1"; } catch (e) { return false; }
}

// ---------- abrir ----------

export function abrirFormVenda({ venda = null, clienteId = "", clienteNome = "" } = {}) {
    if (!venda && !estoqueAtivo().length) {
        avisar("Cadastre uma variedade no Estoque antes de registrar uma venda", { tipo: "erro" });
        return;
    }
    if (!venda && !clientesAtivos().length && !clienteId) {
        // sem clientes ainda: já abre o cadastro de cliente e depois volta para a venda
        abrirFormCliente({ aoSalvar: (id, dados) => abrirFormVenda({ clienteId: id, clienteNome: dados.nome }) });
        return;
    }

    const editando = !!venda;
    form = {
        venda,
        editando,
        clienteId: venda?.clienteId ?? clienteId,
        clienteNomeNovo: clienteNome,
        itens: [],
        proximaChave: 1,
        entrada: editando ? numeroParaCampo(pagoVenda(venda), 2) : "",
        data: venda?.data || dataLocal(),
        retirada: venda?.retirada || "",
        jaEntregue: editando ? entregaVenda(venda) === "entregue" : lembrarEntrega(),
        tentou: false,
        folha: null,
        carga: null
    };
    // levou na hora e em caixas do viveiro: as caixas vão junto com a venda (o aluguel é à parte)
    if (!editando && usaCaixas(configDeCaixas())) {
        form.carga = { linhas: [], soCaixas: true, produtos: produtosDaVenda, extraNoViveiro: new Map(), aoMudar: redesenharCargaVenda };
    }

    if (editando) {
        itensDaVenda(venda).forEach(i => form.itens.push({
            chave: form.proximaChave++,
            produtoId: i.produtoId || "",
            produtoNome: i.produto,
            quantidade: String(i.quantidade),
            preco: i.valor === null || i.valor === undefined || !i.quantidade ? "" : precoParaCampo(i.valor / i.quantidade)
        }));
    } else {
        form.itens.push({ chave: form.proximaChave++, produtoId: "", quantidade: "", preco: "" });
    }

    form.folha = abrirFolha({
        titulo: editando ? "Editar venda" : "Nova venda",
        classe: "folha-venda",
        corpo: corpoDoFormulario(),
        rodape: html`<button type="submit" form="form-venda" class="botao principal largo">${editando ? "Salvar alterações" : "Registrar venda"}</button>`,
        aoFechar: () => { form = null; definirCargaAtual(null); if (seletor) seletor.fechar(); }
    });
    definirCargaAtual(form.carga);
    atualizarResumo();
}

// variedades e quantidades já escolhidas na venda (para as caixas de quem levou na hora)
function produtosDaVenda() {
    if (!form) return [];
    lerModelo();
    const m = new Map();
    form.itens.forEach(it => {
        const p = estoquePorId().get(it.produtoId);
        const q = paraInteiro(it.quantidade);
        if (!p || !Number.isFinite(q) || q < 1) return;
        const chave = chaveItem({ produtoId: p.id });
        const atual = m.get(chave);
        if (atual) atual.falta += q;
        else m.set(chave, { chave, produtoId: p.id, produto: p.nome, falta: q });
    });
    return [...m.values()];
}

function redesenharCargaVenda() {
    if (!form?.carga) return;
    const area = form.folha.el.querySelector("#venda-carga-lista");
    if (area) area.innerHTML = String(htmlListaCarga(form.carga));
    const erro = form.folha.el.querySelector("#venda-carga-erro");
    if (erro) erro.textContent = "";
}

// confere as caixas contra as mudas da venda e monta a retirada (o que não foi em caixas foi a granel)
function retiradaDaVendaComCaixas(dados) {
    const linhas = form.carga.linhas;
    const itens = dados.itens.map(i => ({ produtoId: i.produtoId ?? null, produto: i.produto, quantidade: Number(i.quantidade) }));
    const porChave = new Map(itens.map(i => [chaveItem(i), i]));
    const emCaixas = new Map();
    for (const c of linhas) {
        const k = chaveItem(c);
        if (!porChave.has(k)) return { erro: `As caixas de ${c.produto} são de uma variedade que não está mais na venda. Confira as caixas.` };
        emCaixas.set(k, (emCaixas.get(k) || 0) + Number(c.quantidade));
    }
    for (const [k, q] of emCaixas) {
        const item = porChave.get(k);
        if (q > item.quantidade) return { erro: `Há ${numero(q)} mudas de ${item.produto} em caixas, mas a venda tem ${numero(item.quantidade)}. Confira as caixas.` };
    }
    const cargas = linhas.filter(ehCarregadaEmCaixa).map(linhaParaGravar);
    itens.forEach(i => {
        const resto = i.quantidade - (emCaixas.get(chaveItem(i)) || 0);
        if (resto > 0) cargas.push({ tipoId: null, produtoId: i.produtoId, produto: i.produto, quantidade: resto });
    });
    return { retirada: { id: novoId(), data: dados.data, itens, cargas, criadoEm: Date.now() } };
}

// ---------- HTML ----------

function nomeDoClienteEscolhido() {
    return clientesPorId().get(form.clienteId)?.nome || form.clienteNomeNovo || "";
}

function opcoesProduto(selecionadoId, itemAtual) {
    const naVenda = new Map((form.venda ? itensDaVenda(form.venda) : []).map(i => [i.produtoId, Number(i.quantidade) || 0]));
    const lista = estoqueAtivo();
    const existe = lista.some(p => p.id === selecionadoId);
    return html`
        <option value="">Escolher variedade</option>
        ${lista.map(p => {
            const disponivel = (Number(p.quantidade) || 0) + (naVenda.get(p.id) || 0);
            const rotulo = disponivel > 0 ? `${p.nome} — ${numero(disponivel)} em estoque` : `${p.nome} — sem estoque`;
            const desabilitar = disponivel <= 0 && p.id !== selecionadoId;
            return html`<option value="${p.id}" ${raw(p.id === selecionadoId ? "selected" : "")} ${raw(desabilitar ? "disabled" : "")}>${rotulo}</option>`;
        })}
        ${selecionadoId && !existe ? html`<option value="${selecionadoId}" selected>${itemAtual.produtoNome || "Variedade removida"} (removida)</option>` : ""}`;
}

function htmlItem(item, indice) {
    const podeRemover = form.itens.length > 1;
    return html`
        <fieldset class="item-venda" data-chave="${item.chave}">
            <legend>${form.itens.length > 1 ? `Variedade ${indice + 1}` : "Mudas"}</legend>
            <div class="campo">
                <label for="${idItem(item.chave, "produto")}">Variedade</label>
                <select id="${idItem(item.chave, "produto")}" data-mudanca="venda:campo" data-parte="produtoId" aria-describedby="${idItem(item.chave, "produto")}-erro">
                    ${opcoesProduto(item.produtoId, item)}
                </select>
                <p class="erro-campo" id="${idItem(item.chave, "produto")}-erro" role="alert"></p>
            </div>
            <div class="par">
                ${campo({ id: idItem(item.chave, "quantidade"), rotulo: "Quantidade", valor: item.quantidade, modo: "numeric", placeholder: "Ex.: 500", extra: 'data-entrada="venda:campo" data-parte="quantidade" autocomplete="off"' })}
                ${campo({ id: idItem(item.chave, "preco"), rotulo: "Preço por muda", valor: item.preco, modo: "decimal", placeholder: "Ex.: 1,50", extra: 'data-entrada="venda:campo" data-parte="preco" autocomplete="off"' })}
            </div>
            <p class="dica" id="${idItem(item.chave, "info")}"></p>
            ${podeRemover ? html`<button type="button" class="botao texto" data-acao="venda:remover-item" data-chave="${item.chave}">${icone("lixeira", 18)} Tirar esta variedade</button>` : ""}
        </fieldset>`;
}

function corpoDoFormulario() {
    const nome = nomeDoClienteEscolhido();
    return html`
        <form id="form-venda" data-envio="venda:salvar" novalidate>
            <div class="campo">
                <label id="venda-cliente-rotulo">Cliente</label>
                <button type="button" class="seletor${nome ? "" : " sem-valor"}" id="venda-cliente" data-acao="venda:escolher-cliente" aria-labelledby="venda-cliente-rotulo venda-cliente" aria-describedby="venda-cliente-erro">
                    <span>${nome || "Escolher cliente"}</span>${icone("direita", 20)}
                </button>
                <p class="erro-campo" id="venda-cliente-erro" role="alert"></p>
            </div>

            <div id="venda-itens">${form.itens.map(htmlItem)}</div>
            <p class="erro-campo" id="venda-geral-erro" role="alert"></p>
            <button type="button" class="botao secundario largo" data-acao="venda:mais-item">${icone("adicionar", 18)} Outra variedade</button>
            <p class="dica">Deixe o preço em branco se ainda não combinou: dá para definir depois.</p>

            <div class="grupo-form">
                <div class="campo-com-botao">
                    ${campo({ id: "venda-entrada", rotulo: form.editando ? "Já recebido" : "Entrada (já pagou)", valor: form.entrada, modo: "decimal", placeholder: "R$ 0,00", dica: "Deixe em branco se ainda não pagou nada.", extra: 'data-entrada="venda:campo" data-parte="entrada" autocomplete="off"' })}
                    <button type="button" class="botao secundario" data-acao="venda:pagou-tudo">Pagou tudo</button>
                </div>
            </div>

            <div class="grupo-form">
                ${campo({ id: "venda-data", rotulo: "Data da venda", tipo: "date", valor: form.data, extra: 'data-mudanca="venda:campo" data-parte="data"' })}
                ${form.editando && entregaVenda(form.venda) === "entregue" ? "" : html`
                    ${form.editando ? "" : html`
                        <label class="marcar">
                            <input type="checkbox" id="venda-ja-entregue" data-mudanca="venda:entrega" ${raw(form.jaEntregue ? "checked" : "")}>
                            <span>O cliente já levou as mudas</span>
                        </label>
                        ${form.carga ? html`
                            <div id="venda-carga-grupo" class="carga-venda"${raw(form.jaEntregue ? "" : " hidden")}>
                                <p class="rotulo-grupo">Foi em caixas?</p>
                                <div id="venda-carga-lista">${htmlListaCarga(form.carga)}</div>
                                <p class="erro-campo" id="venda-carga-erro" role="alert"></p>
                                <button type="button" class="botao secundario largo" data-acao="carga:adicionar">${icone("engradado", 20)} Adicionar caixas</button>
                                <p class="dica">O que não for em caixas conta como a granel. O aluguel das caixas é cobrado à parte.</p>
                            </div>` : ""}`}
                    <div id="venda-retirada-grupo"${raw(form.jaEntregue ? " hidden" : "")}>
                        ${campo({ id: "venda-retirada", rotulo: "Retirada ou entrega prevista", tipo: "date", valor: form.retirada, dica: "Opcional. Ajuda a lembrar quando entregar.", extra: 'data-mudanca="venda:campo" data-parte="retirada"' })}
                    </div>`}
            </div>

            <dl class="resumo-venda" id="venda-resumo" aria-live="polite"></dl>
        </form>`;
}

// ---------- ler e validar ----------

function lerModelo() {
    const el = form.folha.el;
    form.itens.forEach(it => {
        it.produtoId = el.querySelector("#" + idItem(it.chave, "produto"))?.value ?? it.produtoId;
        it.quantidade = el.querySelector("#" + idItem(it.chave, "quantidade"))?.value ?? it.quantidade;
        it.preco = el.querySelector("#" + idItem(it.chave, "preco"))?.value ?? it.preco;
    });
    form.entrada = el.querySelector("#venda-entrada")?.value ?? form.entrada;
    form.data = el.querySelector("#venda-data")?.value ?? form.data;
    form.retirada = el.querySelector("#venda-retirada")?.value ?? form.retirada;
    const caixa = el.querySelector("#venda-ja-entregue");
    if (caixa) form.jaEntregue = caixa.checked;
}

function validar() {
    return validarVenda({
        clienteId: form.clienteId,
        itens: form.itens,
        entrada: form.entrada,
        data: form.data,
        retirada: form.jaEntregue ? "" : form.retirada,
        estoque: estoqueAtivo(),
        clientes: clientesAtivos().concat(form.clienteNomeNovo ? [{ id: form.clienteId, nome: form.clienteNomeNovo }] : []),
        itensAntigos: form.venda ? itensDaVenda(form.venda) : [],
        retiradas: form.venda ? retiradasDaVenda(form.venda) : []
    });
}

function atualizarResumo() {
    if (!form) return;
    lerModelo();
    const r = validar();
    const el = form.folha.el;

    const total = r.dados.total;
    const pago = r.dados.valorPago;
    el.querySelector("#venda-resumo").innerHTML = String(html`
        <div class="resumo-linha"><dt>Total</dt><dd class="num">${total === null ? "a definir" : dinheiro(total)}</dd></div>
        <div class="resumo-linha"><dt>${form.editando ? "Já recebido" : "Entrada"}</dt><dd class="num">${dinheiro(pago)}</dd></div>
        ${total === null ? "" : html`<div class="resumo-linha destaque"><dt>Falta receber</dt><dd class="num">${dinheiro(r.saldo)}</dd></div>`}`);

    form.itens.forEach(it => {
        const p = estoquePorId().get(it.produtoId);
        const info = el.querySelector("#" + idItem(it.chave, "info"));
        if (!info) return;
        if (!p) { info.textContent = ""; return; }
        const devolvidas = form.venda ? (itensDaVenda(form.venda).find(i => i.produtoId === p.id)?.quantidade || 0) : 0;
        // ao editar uma venda que já está saindo, lembra quanto desta variedade já foi embora
        const saiu = form.venda && retiradasDaVenda(form.venda).length
            ? (situacaoRetiradas(form.venda).itens.find(i => chaveItem(i) === chaveItem({ produtoId: p.id, produto: p.nome }))?.retirado || 0)
            : 0;
        info.textContent = `Em estoque: ${plural((Number(p.quantidade) || 0) + devolvidas, "muda", "mudas")}${saiu ? `. Já saíram ${numero(saiu)} desta venda.` : ""}`;
    });

    if (form.tentou) mostrarErros(r);
    return r;
}

function mostrarErros(r) {
    const el = form.folha.el;
    mostrarErro(el, "venda-cliente", r.erros.cliente);
    const geral = el.querySelector("#venda-geral-erro");
    if (geral) geral.textContent = r.erros.geral || "";
    form.itens.forEach((it, i) => {
        const e = r.erros.itens[i] || {};
        const pe = el.querySelector("#" + idItem(it.chave, "produto") + "-erro");
        const sel = el.querySelector("#" + idItem(it.chave, "produto"));
        if (pe) pe.textContent = e.produto || "";
        if (sel) { if (e.produto) sel.setAttribute("aria-invalid", "true"); else sel.removeAttribute("aria-invalid"); }
        mostrarErro(el, idItem(it.chave, "quantidade"), e.quantidade);
        mostrarErro(el, idItem(it.chave, "preco"), e.preco);
    });
    mostrarErro(el, "venda-entrada", r.erros.entrada);
    mostrarErro(el, "venda-data", r.erros.data);
    mostrarErro(el, "venda-retirada", r.erros.retirada);
}

function salvar() {
    if (!form) return;
    form.tentou = true;
    const r = atualizarResumo();
    mostrarErros(r);
    if (!r.ok) {
        const alvo = form.folha.el.querySelector('[aria-invalid="true"]') || form.folha.el.querySelector(".campo.com-erro");
        alvo?.scrollIntoView({ block: "center" });
        if (alvo && alvo.focus) alvo.focus({ preventScroll: true });
        return;
    }

    const nomeCliente = nomeDoClienteEscolhido();
    const dados = { ...r.dados, clienteNome: nomeCliente };
    let retiradas = null;
    if (!form.editando && form.jaEntregue && form.carga?.linhas.length) {
        const m = retiradaDaVendaComCaixas(dados);
        if (m.erro) {
            const area = form.folha.el.querySelector("#venda-carga-erro");
            if (area) { area.textContent = m.erro; area.scrollIntoView({ block: "center" }); }
            return;
        }
        retiradas = [m.retirada];
    }
    if (form.editando) {
        editarVenda(form.venda, dados);
        avisar("Venda atualizada");
    } else {
        registrarVenda({ ...dados, entregue: form.jaEntregue, ...(retiradas ? { retiradas } : {}) });
        try { localStorage.setItem(CHAVE_JA_ENTREGUE, form.jaEntregue ? "1" : "0"); } catch (e) { /* sem armazenamento local */ }
        avisar("Venda registrada");
    }
    form.folha.fechar();
}

// ---------- escolher cliente ----------

let buscaCliente = "";

function listaDeClientes() {
    const termo = buscaCliente.trim();
    const lista = clientesAtivos().filter(c => !termo || contem(c.nome, termo) || contem(c.cidade, termo));
    if (!lista.length) {
        return estadoVazio({
            titulo: termo ? "Nenhum cliente com esse nome" : "Nenhum cliente cadastrado",
            texto: termo ? "Confira a escrita ou cadastre um novo cliente." : "",
            rotulo: "Cadastrar novo cliente", acao: "venda:novo-cliente"
        });
    }
    return html`<ul class="lista">${lista.map(c => html`
        <li class="linha">
            <button type="button" class="linha-corpo" data-acao="venda:cliente-escolhido" data-id="${c.id}">
                <span class="linha-titulo">${c.nome}</span>
                ${c.cidade ? html`<span class="linha-sub">${c.cidade}</span>` : ""}
            </button>
            ${c.id === form?.clienteId ? html`<span class="marca-escolhido" aria-label="Escolhido">${icone("check")}</span>` : ""}
        </li>`)}</ul>`;
}

function escolherCliente() {
    buscaCliente = "";
    seletor = abrirFolha({
        titulo: "Escolher cliente",
        classe: "folha-seletor",
        corpo: html`
            <div class="busca">
                ${icone("buscar", 20)}
                <input type="search" id="venda-busca-cliente" placeholder="Buscar cliente" aria-label="Buscar cliente" autocomplete="off" data-entrada="venda:buscar-cliente" data-foco>
            </div>
            <div id="venda-lista-clientes">${listaDeClientes()}</div>`,
        rodape: html`<button type="button" class="botao secundario largo" data-acao="venda:novo-cliente">${icone("adicionar", 18)} Novo cliente</button>`,
        aoFechar: () => { seletor = null; }
    });
}

function definirCliente(id, nomeNovo = "") {
    if (!form) return;
    form.clienteId = id;
    form.clienteNomeNovo = nomeNovo;
    const botao = form.folha.el.querySelector("#venda-cliente");
    botao.classList.remove("sem-valor");
    botao.querySelector("span").textContent = nomeDoClienteEscolhido();
    mostrarErro(form.folha.el, "venda-cliente", "");
    if (seletor) seletor.fechar();
}

// ---------- itens ----------

function redesenharItens() {
    lerModelo();
    form.folha.el.querySelector("#venda-itens").innerHTML = String(html`${form.itens.map(htmlItem)}`);
    atualizarResumo();
}

export const eventos = {
    cliques: {
        "venda:escolher-cliente": () => escolherCliente(),
        "venda:cliente-escolhido": el => definirCliente(el.dataset.id),
        "venda:novo-cliente": () => abrirFormCliente({ aoSalvar: (id, dados) => definirCliente(id, dados.nome) }),
        "venda:mais-item": () => {
            lerModelo();
            const chave = form.proximaChave++;
            form.itens.push({ chave, produtoId: "", quantidade: "", preco: "" });
            redesenharItens();
            form.folha.el.querySelector("#" + idItem(chave, "produto"))?.focus();
        },
        "venda:remover-item": el => {
            lerModelo();
            form.itens = form.itens.filter(i => String(i.chave) !== el.dataset.chave);
            redesenharItens();
        },
        "venda:pagou-tudo": () => {
            const r = atualizarResumo();
            if (r.dados.total === null) {
                avisar("Preencha as variedades e os preços para calcular o total", { tipo: "erro" });
                return;
            }
            form.folha.el.querySelector("#venda-entrada").value = numeroParaCampo(r.dados.total, 2);
            atualizarResumo();
        }
    },
    entradas: {
        "venda:campo": () => atualizarResumo(),
        "venda:buscar-cliente": el => {
            buscaCliente = el.value;
            const area = document.getElementById("venda-lista-clientes");
            if (area) area.innerHTML = String(listaDeClientes());
        }
    },
    mudancas: {
        "venda:campo": () => atualizarResumo(),
        "venda:entrega": el => {
            const grupo = form?.folha.el.querySelector("#venda-retirada-grupo");
            if (grupo) grupo.hidden = el.checked;
            const caixas = form?.folha.el.querySelector("#venda-carga-grupo");
            if (caixas) caixas.hidden = !el.checked;
            atualizarResumo();
        }
    },
    envios: { "venda:salvar": salvar }
};

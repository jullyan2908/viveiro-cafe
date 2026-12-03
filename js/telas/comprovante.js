// Comprovante de venda: a prévia, "Enviar PDF", "Imprimir" e os dados do viveiro (cabeçalho).
// Não é nota fiscal: a nota da venda é emitida à parte, no sistema oficial.

import { html, telefoneParaExibir, mascararTelefone } from "../util.js";
import { abrirFolha, campo, mostrarErro, avisar, icone } from "../ui.js";
import { estado, vendasPorId, clientesPorId } from "../estado.js";
import { montarComprovante, htmlComprovante, desenharPdf, normalizarViveiro, validarViveiro } from "../comprovante.js";
import { salvarDadosViveiro } from "../db.js";
import { entregarArquivo } from "../arquivos.js";

let aberto = null;        // { id (da venda), folha }
let dadosAbertos = null;  // { folha, aoSalvar }
let salvoAgora = null;    // o que acabou de ser salvo, até o Firestore avisar (gravação local é quase imediata)

export function viveiroAtual() {
    const doEstado = normalizarViveiro(estado.meta?.viveiro);
    return doEstado.nome || !salvoAgora ? doEstado : salvoAgora;
}

// ---------- biblioteca do PDF: só é baixada quando alguém abre um comprovante ----------

let carregando = null;
function carregarJsPdf() {
    if (globalThis.jspdf?.jsPDF) return Promise.resolve(globalThis.jspdf.jsPDF);
    if (!carregando) {
        carregando = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = "vendor/jspdf.umd.min.js";
            script.onload = () => (globalThis.jspdf?.jsPDF ? resolve(globalThis.jspdf.jsPDF) : reject(new Error("jsPDF não carregou")));
            script.onerror = () => { carregando = null; script.remove(); reject(new Error("jsPDF não carregou")); };
            document.head.appendChild(script);
        });
    }
    return carregando;
}

// ---------- o comprovante ----------

function dadosDaVenda(v) {
    return montarComprovante({ venda: v, cliente: clientesPorId().get(v.clienteId) || null, viveiro: viveiroAtual(), agora: new Date(), vendas: estado.vendas });
}

export function abrirComprovante(id) {
    const v = vendasPorId().get(id);
    if (!v || v.removido || v.cancelada) return;
    if (!viveiroAtual().nome) {
        abrirDadosViveiro({
            motivo: "Para montar o comprovante, preencha os dados do viveiro. Só o nome é obrigatório.",
            aoSalvar: () => abrirComprovante(id)
        });
        return;
    }
    carregarJsPdf().catch(() => {});   // já vai preparando o "Enviar PDF"
    const dados = dadosDaVenda(v);
    const folha = abrirFolha({
        titulo: "Comprovante da venda",
        classe: "folha-comprovante",
        corpo: html`
            <p class="muted comp-aviso">É assim que o cliente recebe o PDF.</p>
            <div id="comprovante-previa">${htmlComprovante(dados)}</div>`,
        rodape: html`
            <button type="button" class="botao secundario" data-acao="comprovante:imprimir">${icone("imprimir", 20)} Imprimir</button>
            <button type="button" class="botao principal" data-acao="comprovante:enviar">${icone("compartilhar", 20)} Enviar PDF</button>`,
        aoFechar: () => {
            if (aberto?.folha !== folha) return;
            aberto = null;
            desfazerImpressao();
        },
        // venda mudou em outro aparelho (ou recebeu pagamento): a prévia acompanha
        aoAtualizar: f => {
            const atual = vendasPorId().get(id);
            if (!atual || atual.removido || atual.cancelada) { f.fechar(); return; }
            const novos = dadosDaVenda(atual);
            const area = f.el.querySelector("#comprovante-previa");
            if (area) area.innerHTML = String(htmlComprovante(novos));
            prepararImpressao(novos);
        }
    });
    aberto = { id, folha };
    prepararImpressao(dados);
}

// A parte que vai para o papel fica pronta enquanto o comprovante está aberto (na tela ela não aparece).
// Assim sai o comprovante tanto pelo botão Imprimir quanto pelo menu do navegador, e não depende
// de quando o celular avisa que terminou de imprimir.
function prepararImpressao(dados) {
    let area = document.getElementById("impressao");
    if (!area) {
        area = document.createElement("div");
        area.id = "impressao";
        document.body.appendChild(area);
    }
    area.innerHTML = String(htmlComprovante(dados));
    document.body.classList.add("imprimindo");
}

function desfazerImpressao() {
    document.getElementById("impressao")?.remove();
    document.body.classList.remove("imprimindo");
}

async function enviarPdf() {
    if (!aberto) return;
    const v = vendasPorId().get(aberto.id);
    if (!v) return;
    const JsPDF = globalThis.jspdf?.jsPDF;
    if (!JsPDF) {
        // a biblioteca ainda está chegando: no iPhone o compartilhar só funciona logo depois do toque,
        // então não dá para esperar aqui e compartilhar depois
        avisar("Preparando o PDF. Toque de novo em Enviar PDF em instantes.");
        carregarJsPdf().catch(() => avisar("Não foi possível preparar o PDF. Confira a internet e tente de novo.", { tipo: "erro" }));
        return;
    }
    try {
        const dados = dadosDaVenda(v);
        const pdf = desenharPdf(JsPDF, dados).output("blob");
        const resultado = await entregarArquivo({ nome: dados.nomeArquivo, tipo: "application/pdf", conteudo: pdf, titulo: "Comprovante de venda" });
        if (resultado === "baixado") avisar("Comprovante baixado em PDF: procure em Downloads");
    } catch (erro) {
        console.log("Erro ao montar o PDF:", erro);
        avisar("Não foi possível montar o PDF. Tente de novo.", { tipo: "erro" });
    }
}

function imprimir() {
    if (!aberto) return;
    const v = vendasPorId().get(aberto.id);
    if (!v) return;
    prepararImpressao(dadosDaVenda(v));   // com a hora de agora
    window.print();
}

// ---------- dados do viveiro ----------

export function abrirDadosViveiro({ motivo = "", aoSalvar = null } = {}) {
    const atual = viveiroAtual();
    const folha = abrirFolha({
        titulo: "Dados do viveiro",
        corpo: html`
            <p class="texto-dialogo">${motivo || "Saem no cabeçalho de todo comprovante. Só o nome é obrigatório."}</p>
            <form id="form-viveiro" data-envio="viveiro:salvar" novalidate>
                ${campo({ id: "dv-nome", rotulo: "Nome do viveiro", valor: atual.nome, placeholder: "Ex.: Viveiro Santa Luzia", extra: 'autocomplete="organization" autocapitalize="words" maxlength="120" data-foco' })}
                ${campo({ id: "dv-documento", rotulo: "CPF ou CNPJ", valor: atual.documento, placeholder: "000.000.000-00", extra: 'autocomplete="off" autocapitalize="characters" maxlength="20"' })}
                ${campo({ id: "dv-inscricao", rotulo: "Inscrição estadual de produtor", valor: atual.inscricao, extra: 'autocomplete="off" maxlength="40"' })}
                ${campo({ id: "dv-renasem", rotulo: "RENASEM", valor: atual.renasem, extra: 'autocomplete="off" autocapitalize="characters" maxlength="40"' })}
                ${campo({ id: "dv-endereco", rotulo: "Endereço", valor: atual.endereco, placeholder: "Ex.: Estrada do Retiro, km 4", extra: 'autocomplete="off" maxlength="160"' })}
                ${campo({ id: "dv-cidade", rotulo: "Cidade e estado", valor: atual.cidade, placeholder: "Ex.: Pouso Alto/MG", extra: 'autocomplete="off" autocapitalize="words" maxlength="80"' })}
                ${campo({ id: "dv-telefone", rotulo: "Telefone", tipo: "tel", modo: "tel", valor: telefoneParaExibir(atual.telefone), placeholder: "(DD) 9XXXX-XXXX", extra: 'autocomplete="off" data-entrada="viveiro:mascara"' })}
                ${campo({ id: "dv-pix", rotulo: "Chave PIX", valor: atual.pix, dica: "Sai no comprovante quando falta pagar.", extra: 'autocomplete="off" maxlength="100"' })}
            </form>`,
        rodape: html`<button type="submit" form="form-viveiro" class="botao principal largo">Salvar dados</button>`,
        aoFechar: () => { dadosAbertos = null; }
    });
    dadosAbertos = { folha, aoSalvar };
}

const CAMPOS_FORM = { nome: "dv-nome", documento: "dv-documento", inscricao: "dv-inscricao", renasem: "dv-renasem", endereco: "dv-endereco", cidade: "dv-cidade", telefone: "dv-telefone", pix: "dv-pix" };

function salvarViveiro() {
    if (!dadosAbertos) return;
    const { folha, aoSalvar } = dadosAbertos;
    const campos = {};
    for (const [campo, id] of Object.entries(CAMPOS_FORM)) campos[campo] = folha.el.querySelector("#" + id).value;
    const r = validarViveiro(campos);
    for (const [campo, id] of Object.entries(CAMPOS_FORM)) mostrarErro(folha.el, id, r.erros[campo] || "");
    if (!r.ok) {
        folha.el.querySelector('#form-viveiro [aria-invalid="true"]')?.focus();
        return;
    }
    salvarDadosViveiro(r.dados);
    salvoAgora = r.dados;
    folha.fechar();
    avisar("Dados do viveiro salvos");
    if (aoSalvar) aoSalvar(r.dados);
}

export const eventos = {
    cliques: {
        "comprovante:abrir": el => abrirComprovante(el.dataset.id),
        "comprovante:enviar": () => { enviarPdf(); },
        "comprovante:imprimir": () => imprimir(),
        "mais:viveiro": () => abrirDadosViveiro()
    },
    entradas: {
        "viveiro:mascara": el => { el.value = mascararTelefone(el.value); }
    },
    envios: {
        "viveiro:salvar": salvarViveiro
    }
};

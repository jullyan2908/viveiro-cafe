// ======================================
// Enviar o resumo das retiradas: da última retirada ou de todas, em imagem (PNG, pelo
// compartilhar do celular) ou em texto (WhatsApp). A imagem fica pronta antes do toque
// em Enviar imagem, porque no iPhone o compartilhar só funciona logo depois do toque.
// ======================================

import { estado, clientesPorId } from "../estado.js";
import { html, dataBR, linkWhatsApp, plural } from "../util.js";
import { abrirFolha, avisar, icone } from "../ui.js";
import { situacaoRetiradas, mensagemRetirada, mensagemTodasRetiradas } from "../regras.js";
import { dadosResumoRetirada, dadosResumoRetiradas, gerarImagemResumo, carregarIcone, nomeArquivoResumo } from "../imagem-resumo.js";
import { entregarArquivo } from "../arquivos.js";
import { viveiroAtual } from "./comprovante.js";

// aberto: { folha, modo, vendaId, opcoes: { ultima, todas } }
//   cada opção: { texto, link, explica, dados, nome, imagem: null | { blob, url, largura, altura }, gerando, erro }
let aberto = null;

// sem telefone do cliente, o WhatsApp abre para escolher a conversa
const linkDoTexto = (telefone, texto) => linkWhatsApp(telefone, texto) || `https://wa.me/?text=${encodeURIComponent(texto)}`;

function montarOpcoes(v) {
    const sit = situacaoRetiradas(v);
    const ultima = sit.retiradas[0];
    const cliente = clientesPorId().get(v.clienteId) || null;
    const viveiro = viveiroAtual();
    const opcao = (texto, dados, explica) => ({
        texto, dados, explica,
        link: linkDoTexto(cliente?.telefone, texto),
        nome: nomeArquivoResumo(dados),
        imagem: null, gerando: null, erro: false
    });
    return {
        ultima: opcao(mensagemRetirada(cliente, v, ultima), dadosResumoRetirada({ venda: v, retirada: ultima, cliente, viveiro }),
            `Resumo da retirada de ${dataBR(ultima.data)}. Mande em imagem ou em texto.`),
        todas: opcao(mensagemTodasRetiradas(cliente, v), dadosResumoRetiradas({ venda: v, cliente, viveiro }),
            `Resumo das ${plural(sit.retiradas.length, "retirada", "retiradas")} desta venda, cada caminhão com a data. Mande em imagem ou em texto.`),
        quantas: sit.retiradas.length
    };
}

export function abrirResumo(vendaId) {
    const v = estado.vendas.find(x => x.id === vendaId);
    if (!v || !situacaoRetiradas(v).retiradas.length) return;
    const { quantas, ...opcoes } = montarOpcoes(v);
    const atual = { folha: null, modo: "ultima", vendaId, opcoes };
    aberto = atual;
    atual.folha = abrirFolha({
        titulo: "Enviar resumo",
        classe: "folha-resumo",
        corpo: html`
            ${quantas > 1 ? html`
                <div class="alternador" role="group" aria-label="De quais retiradas">
                    <button type="button" data-acao="resumo:modo" data-modo="ultima" aria-pressed="true">Última retirada</button>
                    <button type="button" data-acao="resumo:modo" data-modo="todas" aria-pressed="false">Todas as retiradas</button>
                </div>` : ""}
            <p class="muted" id="resumo-explica">${opcoes.ultima.explica}</p>
            <figure class="resumo-imagem" id="resumo-imagem" aria-busy="true">
                <p class="muted">Preparando a imagem…</p>
            </figure>
            <p class="rotulo-lista">Em texto</p>
            <p class="resumo-texto" id="resumo-texto">${opcoes.ultima.texto}</p>`,
        rodape: html`
            <a class="botao secundario" id="resumo-enviar-texto" href="${opcoes.ultima.link}" target="_blank" rel="noopener">${icone("conversa", 20)} Enviar texto</a>
            <button type="button" class="botao principal" data-acao="resumo:imagem" id="resumo-enviar-imagem" disabled>${icone("compartilhar", 20)} Enviar imagem</button>`,
        aoFechar: () => {
            Object.values(atual.opcoes).forEach(o => { if (o.imagem) URL.revokeObjectURL(o.imagem.url); });
            if (aberto === atual) aberto = null;
        }
    });
    mostrar(atual);
}

// mostra a opção escolhida; a imagem de cada opção é feita uma vez só
function mostrar(atual) {
    const el = atual.folha.el;
    const o = atual.opcoes[atual.modo];
    el.querySelectorAll('[data-acao="resumo:modo"]').forEach(b => b.setAttribute("aria-pressed", b.dataset.modo === atual.modo ? "true" : "false"));
    el.querySelector("#resumo-explica").textContent = o.explica;
    el.querySelector("#resumo-texto").textContent = o.texto;
    el.querySelector("#resumo-enviar-texto").href = o.link;
    const figura = el.querySelector("#resumo-imagem");
    const botao = el.querySelector("#resumo-enviar-imagem");
    if (o.imagem) {
        const img = document.createElement("img");
        img.src = o.imagem.url;
        img.width = o.imagem.largura;
        img.height = o.imagem.altura;
        img.alt = atual.modo === "todas" ? "Imagem do resumo de todas as retiradas" : `Imagem do resumo da retirada de ${o.dados.data}`;
        figura.replaceChildren(img);
        figura.removeAttribute("aria-busy");
        botao.disabled = false;
        return;
    }
    botao.disabled = true;
    if (o.erro) {
        figura.removeAttribute("aria-busy");
        figura.innerHTML = String(html`<p class="aviso-bloco">Não deu para preparar a imagem neste aparelho. Mande o resumo em texto.</p>`);
        return;
    }
    figura.setAttribute("aria-busy", "true");
    figura.innerHTML = String(html`<p class="muted">Preparando a imagem…</p>`);
    if (!o.gerando) {
        o.gerando = carregarIcone()
            .then(img => gerarImagemResumo(o.dados, { icone: img }))
            .then(r => {
                if (aberto !== atual) { URL.revokeObjectURL(r.url); return; }
                o.imagem = r;
            })
            .catch(erro => {
                console.log("Imagem do resumo:", erro);
                o.erro = true;
            })
            .finally(() => {
                o.gerando = null;
                if (aberto === atual && atual.opcoes[atual.modo] === o) mostrar(atual);
            });
    }
}

// chamada direto do toque, com a imagem já pronta (o iPhone exige)
async function enviarImagem() {
    const atual = aberto;
    const o = atual?.opcoes[atual.modo];
    if (!o?.imagem) return;
    const resultado = await entregarArquivo({
        nome: o.nome, tipo: "image/png", conteudo: o.imagem.blob,
        titulo: atual.modo === "todas" ? "Resumo das retiradas" : "Resumo da retirada"
    });
    if (resultado === "baixado") avisar("Imagem baixada");
}

export const eventos = {
    cliques: {
        "venda:resumo": el => abrirResumo(el.dataset.id),
        "resumo:modo": el => {
            if (!aberto || aberto.modo === el.dataset.modo || !aberto.opcoes[el.dataset.modo]) return;
            aberto.modo = el.dataset.modo;
            mostrar(aberto);
        },
        "resumo:imagem": () => { enviarImagem(); }
    }
};

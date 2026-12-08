// ======================================
// Enviar o resumo da última retirada: em imagem (PNG, pelo compartilhar do celular)
// ou em texto (WhatsApp). A imagem fica pronta ao abrir a janela, porque no iPhone
// o compartilhar só funciona logo depois do toque.
// ======================================

import { estado, clientesPorId } from "../estado.js";
import { html, dataBR, linkWhatsApp } from "../util.js";
import { abrirFolha, avisar, icone } from "../ui.js";
import { situacaoRetiradas, mensagemRetirada } from "../regras.js";
import { dadosResumoRetirada, gerarImagemResumo, carregarIcone, nomeArquivoResumo } from "../imagem-resumo.js";
import { entregarArquivo } from "../arquivos.js";
import { viveiroAtual } from "./comprovante.js";

let aberto = null; // { folha, blob, url, nome, pronto }

// sem telefone do cliente, o WhatsApp abre para escolher a conversa
const linkDoTexto = (telefone, texto) => linkWhatsApp(telefone, texto) || `https://wa.me/?text=${encodeURIComponent(texto)}`;

export function abrirResumo(vendaId) {
    const v = estado.vendas.find(x => x.id === vendaId);
    const ultima = v ? situacaoRetiradas(v).retiradas[0] : null;
    if (!v || !ultima) return;
    const cliente = clientesPorId().get(v.clienteId) || null;
    const texto = mensagemRetirada(cliente, v, ultima);
    const dados = dadosResumoRetirada({ venda: v, retirada: ultima, cliente, viveiro: viveiroAtual() });
    const atual = { folha: null, blob: null, url: "", nome: nomeArquivoResumo(dados), pronto: false };
    aberto = atual;
    atual.folha = abrirFolha({
        titulo: "Enviar resumo",
        classe: "folha-resumo",
        corpo: html`
            <p class="muted">Resumo da retirada de ${dataBR(ultima.data)}. Mande em imagem ou em texto.</p>
            <figure class="resumo-imagem" id="resumo-imagem" aria-busy="true">
                <p class="muted" id="resumo-preparando">Preparando a imagem…</p>
            </figure>
            <p class="rotulo-lista">Em texto</p>
            <p class="resumo-texto">${texto}</p>`,
        rodape: html`
            <a class="botao secundario" href="${linkDoTexto(cliente?.telefone, texto)}" target="_blank" rel="noopener">${icone("conversa", 20)} Enviar texto</a>
            <button type="button" class="botao principal" data-acao="resumo:imagem" id="resumo-enviar-imagem" disabled>${icone("compartilhar", 20)} Enviar imagem</button>`,
        aoFechar: () => {
            if (atual.url) URL.revokeObjectURL(atual.url);
            if (aberto === atual) aberto = null;
        }
    });

    carregarIcone()
        .then(img => gerarImagemResumo(dados, { icone: img }))
        .then(r => {
            if (aberto !== atual) { URL.revokeObjectURL(r.url); return; }
            Object.assign(atual, { blob: r.blob, url: r.url, pronto: true });
            const figura = atual.folha.el.querySelector("#resumo-imagem");
            const img = document.createElement("img");
            img.src = r.url;
            img.width = r.largura;
            img.height = r.altura;
            img.alt = `Imagem do resumo da retirada de ${dataBR(ultima.data)}`;
            figura.replaceChildren(img);
            figura.removeAttribute("aria-busy");
            atual.folha.el.querySelector("#resumo-enviar-imagem").disabled = false;
        })
        .catch(erro => {
            console.log("Imagem do resumo:", erro);
            if (aberto !== atual) return;
            const figura = atual.folha.el.querySelector("#resumo-imagem");
            figura.removeAttribute("aria-busy");
            figura.innerHTML = String(html`<p class="aviso-bloco">Não deu para preparar a imagem neste aparelho. Mande o resumo em texto.</p>`);
        });
}

// chamada direto do toque, com a imagem já pronta (o iPhone exige)
async function enviarImagem() {
    const atual = aberto;
    if (!atual?.pronto) return;
    const resultado = await entregarArquivo({ nome: atual.nome, tipo: "image/png", conteudo: atual.blob, titulo: "Resumo da retirada" });
    if (resultado === "baixado") avisar("Imagem baixada");
}

export const eventos = {
    cliques: {
        "venda:resumo": el => abrirResumo(el.dataset.id),
        "resumo:imagem": () => { enviarImagem(); }
    }
};

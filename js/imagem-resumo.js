// ======================================
// Resumo da retirada em imagem (PNG), para mandar pelo WhatsApp.
// Desenhado num canvas, sem bibliotecas. O resumo em texto continua o mesmo (mensagemRetirada).
// ======================================

import { numero, plural, ehDataISO, dataBR } from "./util.js";
import { situacaoRetiradas } from "./regras.js";
import { linhasDaRetirada } from "./caixas.js";

const LARGURA = 1080;
const MARGEM = 72;
const SERIFA = 'Charter, "Bitstream Charter", Cambria, "Noto Serif", Georgia, serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const COR = {
    papel: "#FFFDF8",
    tinta: "#2B1A0C",
    tinta2: "#6B5A45",
    linha: "#E6DCCB",
    faixa: "#241509",
    faixaTexto: "#F1E6D2",
    faixaTexto2: "#C9BBA2",
    verde: "#5E7D3A",
    trilho: "#ECE3D3",
    laranja: "#9C4F12"
};

// ---------- os dados (sem desenho: dá para testar) ----------

// o que vale para os dois jeitos: viveiro, cliente e quanto já saiu da venda
function dadosComuns(venda, cliente, viveiro) {
    const sit = situacaoRetiradas(venda);
    return {
        viveiro: String(viveiro?.nome || "").trim(),
        telefone: String(viveiro?.telefone || "").trim(),
        cliente: String(cliente?.nome || venda?.clienteNome || "").trim(),
        retirado: numero(sit.retirado),
        total: numero(sit.total),
        falta: sit.falta,
        textoFalta: sit.falta > 0 ? `Faltam ${numero(sit.falta)} mudas` : "Todas as mudas foram retiradas",
        pct: sit.total > 0 ? Math.min(1, sit.retirado / sit.total) : 0,
        variedades: sit.itens.length > 1
            ? sit.itens.map(i => ({ produto: i.produto || "Mudas", texto: `${numero(i.retirado)} de ${numero(i.quantidade)}` }))
            : [],
        sit
    };
}

const linhasParaMostrar = (retirada, venda) => linhasDaRetirada(retirada, venda).filter(l => l.quantidade > 0);
const formatarLinhas = linhas => linhas.map(l => ({ produto: l.produto || "Mudas", comoFoi: l.comoFoi || "", quantidade: numero(l.quantidade) }));

// a última retirada: o que foi neste caminhão
export function dadosResumoRetirada({ venda, retirada, cliente = null, viveiro = {} }) {
    const { sit, ...comuns } = dadosComuns(venda, cliente, viveiro);
    const linhas = linhasParaMostrar(retirada, venda);
    const caixas = linhas.reduce((s, l) => s + (l.caixas || 0), 0);
    return {
        modo: "ultima",
        ...comuns,
        data: ehDataISO(retirada?.data) ? dataBR(retirada.data) : "",
        linhas: formatarLinhas(linhas),
        totalCaminhao: numero(linhas.reduce((s, l) => s + l.quantidade, 0)),
        caixas: caixas > 0 ? `Em ${plural(caixas, "caixa", "caixas")} do viveiro` : "",
        obs: String(retirada?.obs || "").trim()
    };
}

// todas as retiradas: cada caminhão, da mais antiga para a mais nova
export function dadosResumoRetiradas({ venda, cliente = null, viveiro = {} }) {
    const { sit, ...comuns } = dadosComuns(venda, cliente, viveiro);
    const variasVariedades = sit.itens.length > 1;
    const retiradas = sit.retiradas.slice().reverse().map(r => {
        const linhas = linhasParaMostrar(r, venda);
        return {
            data: ehDataISO(r.data) ? dataBR(r.data) : "Sem data",
            total: numero(linhas.reduce((s, l) => s + l.quantidade, 0)),
            // uma variedade só, sem caixas e numa linha: a data e o total já dizem tudo
            linhas: variasVariedades || linhas.length > 1 || linhas.some(l => l.comoFoi) ? formatarLinhas(linhas) : [],
            obs: String(r.obs || "").trim()
        };
    });
    const ultima = sit.retiradas[0];
    return {
        modo: "todas",
        ...comuns,
        data: ultima && ehDataISO(ultima.data) ? dataBR(ultima.data) : "",
        dataVenda: ehDataISO(venda?.data) ? dataBR(venda.data) : "",
        retiradas
    };
}

export function nomeArquivoResumo(d) {
    const limpar = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    return [d.modo === "todas" ? "resumo-retiradas" : "resumo-retirada", limpar(d.cliente), limpar(d.data)].filter(Boolean).join("-") + ".png";
}

// ---------- o desenho ----------

function quebrar(ctx, texto, largura) {
    const palavras = String(texto).split(/\s+/).filter(Boolean);
    const linhas = [];
    let atual = "";
    palavras.forEach(p => {
        const tentativa = atual ? `${atual} ${p}` : p;
        if (!atual || ctx.measureText(tentativa).width <= largura) atual = tentativa;
        else { linhas.push(atual); atual = p; }
    });
    if (atual) linhas.push(atual);
    return linhas.length ? linhas : [""];
}

function retangulo(ctx, x, y, w, h, r) {
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
    else {
        const rr = Math.min(r, w / 2, h / 2);
        ctx.moveTo(x + rr, y);
        ctx.arcTo(x + w, y, x + w, y + h, rr);
        ctx.arcTo(x + w, y + h, x, y + h, rr);
        ctx.arcTo(x, y + h, x, y, rr);
        ctx.arcTo(x, y, x + w, y, rr);
        ctx.closePath();
    }
    ctx.fill();
}

// desenha (ou só mede, com desenhar: false) e devolve a altura usada
export function desenharResumo(ctx, d, { icone = null, desenhar = true } = {}) {
    const W = LARGURA;
    const M = MARGEM;
    const D = W - M;
    const UTIL = W - 2 * M;
    const fonte = (peso, tam, fam = SANS) => { ctx.font = `${peso} ${tam}px ${fam}`; };
    const escrever = (t, x, y, { cor = COR.tinta, alinhar = "left" } = {}) => {
        if (!desenhar) return;
        ctx.fillStyle = cor;
        ctx.textAlign = alinhar;
        ctx.fillText(t, x, y);
    };
    const traco = (y, cor = COR.linha, espessura = 2) => {
        if (!desenhar) return;
        ctx.fillStyle = cor;
        ctx.fillRect(M, y, UTIL, espessura);
    };
    ctx.textBaseline = "alphabetic";

    // ---- faixa do topo: o ícone e o nome do viveiro ----
    const FAIXA = 168;
    const LADO = 92;
    if (desenhar) {
        ctx.fillStyle = COR.faixa;
        ctx.fillRect(0, 0, W, FAIXA);
        if (icone) ctx.drawImage(icone, M, (FAIXA - LADO) / 2, LADO, LADO);
    }
    const xNome = icone ? M + LADO + 28 : M;
    const larNome = D - xNome;
    let tam = 46;
    fonte(700, tam, SERIFA);
    const todas = d.modo === "todas";
    const subtitulo = todas ? "Resumo das retiradas" : "Resumo da retirada";
    const nome = d.viveiro || subtitulo;
    while (tam > 30 && ctx.measureText(nome).width > larNome) { tam -= 2; fonte(700, tam, SERIFA); }
    if (d.viveiro) {
        escrever(nome, xNome, 80, { cor: COR.faixaTexto });
        fonte(500, 28);
        escrever(subtitulo, xNome, 124, { cor: COR.faixaTexto2 });
    } else {
        escrever(nome, xNome, 100, { cor: COR.faixaTexto });
    }

    // ---- título: a retirada (com a data) ou todas; e o cliente ----
    let y = FAIXA + 92;
    fonte(700, 56, SERIFA);
    const titulo = todas ? "Todas as retiradas" : (d.data ? `Retirada de ${d.data}` : "Retirada de mudas");
    quebrar(ctx, titulo, UTIL).forEach((l, i) => {
        if (i) y += 64;
        escrever(l, M, y);
    });
    if (d.cliente) {
        fonte(600, 34);
        quebrar(ctx, d.cliente, UTIL).forEach(l => { y += 52; escrever(l, M, y, { cor: COR.tinta2 }); });
    }
    if (todas && d.dataVenda) {
        fonte(400, 29);
        y += 44;
        escrever(`Venda de ${d.dataVenda}`, M, y, { cor: COR.tinta2 });
    }

    y = todas ? desenharCaminhoes(y) : desenharEsteCaminhao(y);
    return desenharAteAgora(y);

    // ---- todas: cada caminhão com a data, o total e o que levou ----
    function desenharCaminhoes(y) {
        y += 76;
        fonte(600, 27);
        escrever("Cada caminhão", M, y, { cor: COR.tinta2 });
        y += 20;
        traco(y, COR.tinta, 3);
        y += 3;
        d.retiradas.forEach(r => {
            fonte(700, 34);
            y += 54;
            escrever(r.data, M, y);
            escrever(r.total, D, y, { alinhar: "right" });
            r.linhas.forEach(l => {
                fonte(400, 29);
                const larQtd = ctx.measureText(l.quantidade).width;
                const partes = quebrar(ctx, l.comoFoi ? `${l.produto}, ${l.comoFoi}` : l.produto, UTIL - larQtd - 40);
                y += 42;
                partes.forEach((p, k) => escrever(p, M, y + k * 38, { cor: COR.tinta2 }));
                escrever(l.quantidade, D, y, { alinhar: "right", cor: COR.tinta2 });
                y += (partes.length - 1) * 38;
            });
            if (r.obs) {
                fonte("italic 400", 27);
                quebrar(ctx, r.obs, UTIL).forEach(l => { y += 40; escrever(l, M, y, { cor: COR.tinta2 }); });
            }
            y += 26;
            traco(y);
            y += 2;
        });
        return y;
    }

    // ---- a última: o que foi neste caminhão ----
    function desenharEsteCaminhao(y) {
        y += 76;
        fonte(600, 27);
        escrever("Neste caminhão", M, y, { cor: COR.tinta2 });
        y += 20;
        traco(y, COR.tinta, 3);
        y += 3;
        d.linhas.forEach(l => {
            fonte(700, 34);
            const larQtd = ctx.measureText(l.quantidade).width;
            fonte(500, 34);
            const prod = quebrar(ctx, l.produto, UTIL - larQtd - 40);
            let yy = y + 54;
            prod.forEach((p, k) => escrever(p, M, yy + k * 44));
            fonte(700, 34);
            escrever(l.quantidade, D, yy, { alinhar: "right" });
            yy += (prod.length - 1) * 44;
            if (l.comoFoi) {
                fonte(400, 29);
                yy += 42;
                escrever(l.comoFoi, M, yy, { cor: COR.tinta2 });
            }
            y = yy + 26;
            traco(y);
            y += 2;
        });
        // com uma linha só, o total é a própria linha
        if (d.linhas.length > 1) {
            fonte(700, 34);
            y += 56;
            escrever("Total", M, y);
            escrever(`${d.totalCaminhao} mudas`, D, y, { alinhar: "right" });
        }
        if (d.caixas) {
            fonte(400, 29);
            y += 44;
            escrever(d.caixas, M, y, { cor: COR.tinta2 });
        }
        if (d.obs) {
            fonte(400, 29);
            quebrar(ctx, `Observação: ${d.obs}`, UTIL).forEach(l => { y += 44; escrever(l, M, y, { cor: COR.tinta2 }); });
        }
        return y;
    }

    // ---- até agora: quanto já saiu da venda; e o rodapé ----
    function desenharAteAgora(y) {
        y += 84;
        fonte(600, 27);
        escrever("Até agora", M, y, { cor: COR.tinta2 });
        y += 92;
        fonte(700, 88, SERIFA);
        escrever(d.retirado, M, y);
        const larNum = ctx.measureText(d.retirado).width;
        fonte(500, 34);
        escrever(`de ${d.total} mudas`, M + larNum + 20, y, { cor: COR.tinta2 });
        y += 34;
        if (desenhar) {
            ctx.fillStyle = COR.trilho;
            retangulo(ctx, M, y, UTIL, 28, 14);
            if (d.pct > 0) {
                ctx.fillStyle = COR.verde;
                retangulo(ctx, M, y, Math.max(28, UTIL * d.pct), 28, 14);
            }
        }
        y += 28 + 56;
        fonte(700, 33);
        escrever(d.textoFalta, M, y, { cor: d.falta > 0 ? COR.laranja : COR.verde });
        if (d.variedades.length) {
            y += 14;
            d.variedades.forEach(v => {
                fonte(500, 30);
                const larT = ctx.measureText(v.texto).width;
                fonte(400, 30);
                const prod = quebrar(ctx, v.produto, UTIL - larT - 40);
                y += 50;
                prod.forEach((p, k) => escrever(p, M, y + k * 40, { cor: COR.tinta2 }));
                fonte(500, 30);
                escrever(v.texto, D, y, { alinhar: "right", cor: COR.tinta2 });
                y += (prod.length - 1) * 40;
            });
        }

        // ---- rodapé: o viveiro e o telefone ----
        if (d.viveiro || d.telefone) {
            y += 72;
            traco(y);
            y += 58;
            fonte(600, 28);
            const larTel = d.telefone ? ctx.measureText(d.telefone).width + 32 : 0;
            if (d.viveiro) escrever(quebrar(ctx, d.viveiro, UTIL - larTel)[0], M, y, { cor: COR.tinta2 });
            if (d.telefone) escrever(d.telefone, D, y, { alinhar: "right", cor: COR.tinta2 });
        }
        return Math.ceil(y + 64);
    }
}

// o ícone do app, para a faixa do topo (se não carregar, a imagem sai sem ele)
let iconePronto = null;
export function carregarIcone(src = "icons/icon-192.png") {
    if (!iconePronto) {
        iconePronto = new Promise(resolve => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => { iconePronto = null; resolve(null); };
            img.src = src;
        });
    }
    return iconePronto;
}

// gera o PNG; devolve { blob, url } (url para mostrar a prévia; revogue quando não precisar mais)
export async function gerarImagemResumo(d, { icone = null } = {}) {
    const canvas = document.createElement("canvas");
    canvas.width = LARGURA;
    canvas.height = 16;
    const ctx = canvas.getContext("2d");
    const altura = desenharResumo(ctx, d, { icone, desenhar: false });
    canvas.height = altura;
    ctx.fillStyle = COR.papel;
    ctx.fillRect(0, 0, LARGURA, altura);
    desenharResumo(ctx, d, { icone, desenhar: true });
    const blob = await new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error("Não deu para gerar a imagem"))), "image/png"));
    return { blob, url: URL.createObjectURL(blob), largura: LARGURA, altura };
}

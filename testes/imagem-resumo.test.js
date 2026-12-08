process.env.TZ = "America/Sao_Paulo";
import { test } from "node:test";
import assert from "node:assert/strict";
import { dadosResumoRetirada, nomeArquivoResumo, desenharResumo } from "../js/imagem-resumo.js";

const CAT = { produtoId: "e1", produto: "Catuaí Vermelho 144" };
const MN = { produtoId: "e2", produto: "Mundo Novo 379" };
const cx = (cabe, p, caixas) => ({ tipoId: "t" + cabe, cabe, aluguelDia: 1, ...p, caixas, quantidade: caixas * cabe });
const gr = (p, quantidade) => ({ tipoId: null, ...p, quantidade });
const ret = (id, data, cargas, obs, criadoEm) => {
    const itens = new Map();
    cargas.forEach(c => {
        const a = itens.get(c.produtoId);
        if (a) a.quantidade += c.quantidade;
        else itens.set(c.produtoId, { produtoId: c.produtoId, produto: c.produto, quantidade: c.quantidade });
    });
    return { id, data, itens: [...itens.values()], cargas, ...(obs ? { obs } : {}), criadoEm };
};
const venda = {
    id: "v9", clienteId: "c7", clienteNome: "Fazenda Santa Rita", data: "2026-10-20",
    itens: [{ ...CAT, quantidade: 20000, valor: 22000 }, { ...MN, quantidade: 5000, valor: 6000 }],
    retiradas: [
        ret("r1", "2026-10-22", [cx(54, CAT, 50), cx(45, CAT, 30)], "Caminhão do Zé", 1),
        ret("r2", "2026-10-29", [gr(CAT, 3000)], "", 2),
        ret("r3", "2026-11-05", [cx(54, CAT, 60), cx(45, MN, 50), gr(MN, 750)], "", 3),
        ret("r4", "2026-12-08", [cx(54, CAT, 40), cx(45, CAT, 20), cx(45, MN, 30), gr(MN, 500)], "Caminhão do Tião", 4)
    ]
};
const viveiro = { nome: "Viveiro Boa Muda", telefone: "(35) 99988-7766" };

test("resumo em imagem: os dados da última retirada, com o que foi em cada linha", () => {
    const d = dadosResumoRetirada({ venda, retirada: venda.retiradas[3], cliente: { nome: "Fazenda Santa Rita" }, viveiro });
    assert.equal(d.viveiro, "Viveiro Boa Muda");
    assert.equal(d.telefone, "(35) 99988-7766");
    assert.equal(d.cliente, "Fazenda Santa Rita");
    assert.equal(d.data, "08/12/2026");
    assert.deepEqual(d.linhas.map(l => [l.produto, l.comoFoi, l.quantidade]), [
        ["Catuaí Vermelho 144", "40 caixas de 54", "2.160"],
        ["Catuaí Vermelho 144", "20 caixas de 45", "900"],
        ["Mundo Novo 379", "30 caixas de 45", "1.350"],
        ["Mundo Novo 379", "a granel", "500"]
    ]);
    assert.equal(d.totalCaminhao, "4.910");
    assert.equal(d.caixas, "Em 90 caixas do viveiro");
    assert.equal(d.obs, "Caminhão do Tião");
    assert.deepEqual([d.retirado, d.total, d.falta, d.textoFalta], ["18.200", "25.000", 6800, "Faltam 6.800 mudas"]);
    assert.equal(d.pct, 18200 / 25000);
    assert.deepEqual(d.variedades, [
        { produto: "Catuaí Vermelho 144", texto: "13.350 de 20.000" },
        { produto: "Mundo Novo 379", texto: "4.850 de 5.000" }
    ]);
    assert.equal(nomeArquivoResumo(d), "resumo-retirada-fazenda-santa-rita-08-12-2026.png");
});

test("resumo em imagem: sem caixas, uma variedade, tudo retirado e sem dados do viveiro", () => {
    const simples = {
        id: "v2", clienteId: "c1", clienteNome: "Antônio Ferreira", data: "2026-11-20",
        itens: [{ ...CAT, quantidade: 5500, valor: 6000 }],
        retiradas: [
            { id: "s1", data: "2026-11-25", itens: [{ ...CAT, quantidade: 3000 }], criadoEm: 1 },
            { id: "s2", data: "2026-12-08", itens: [{ ...CAT, quantidade: 2500 }], criadoEm: 2 }
        ]
    };
    const d = dadosResumoRetirada({ venda: simples, retirada: simples.retiradas[1], cliente: null, viveiro: {} });
    assert.equal(d.cliente, "Antônio Ferreira", "sem cadastro, usa o nome guardado na venda");
    assert.deepEqual(d.linhas, [{ produto: "Catuaí Vermelho 144", comoFoi: "", quantidade: "2.500" }]);
    assert.equal(d.caixas, "");
    assert.equal(d.falta, 0);
    assert.equal(d.textoFalta, "Todas as mudas foram retiradas");
    assert.equal(d.pct, 1);
    assert.deepEqual(d.variedades, [], "uma variedade só: sem a lista por variedade");
    assert.equal(d.viveiro, "");
    assert.equal(nomeArquivoResumo(d), "resumo-retirada-antonio-ferreira-08-12-2026.png");
});

// um contexto de canvas de mentira: mede o texto pela quantidade de letras e guarda o que foi escrito
function contextoFalso() {
    const escritos = [];
    const ctx = {
        font: "", fillStyle: "", textAlign: "left", textBaseline: "alphabetic",
        measureText(t) { const tam = Number((/(\d+)px/.exec(this.font) || [0, 16])[1]); return { width: String(t).length * tam * 0.55 }; },
        fillText(t, x, y) { escritos.push({ t, x, y, fonte: this.font, cor: this.fillStyle }); },
        fillRect() {}, beginPath() {}, roundRect() {}, fill() {}, drawImage() {}
    };
    return { ctx, escritos };
}

test("desenho: mede igual ao que desenha, cresce com as linhas e não passa da largura", () => {
    const d = dadosResumoRetirada({ venda, retirada: venda.retiradas[3], cliente: { nome: "Fazenda Santa Rita" }, viveiro });
    const { ctx, escritos } = contextoFalso();
    const medida = desenharResumo(ctx, d, { desenhar: false });
    assert.equal(escritos.length, 0, "medir não desenha nada");
    const altura = desenharResumo(ctx, d, { desenhar: true });
    assert.equal(altura, medida);
    const textos = escritos.map(e => e.t);
    for (const t of ["Viveiro Boa Muda", "Resumo da retirada", "Retirada de 08/12/2026", "Fazenda Santa Rita", "Neste caminhão", "40 caixas de 54",
        "a granel", "Total", "4.910 mudas", "Em 90 caixas do viveiro", "Observação: Caminhão do Tião", "Até agora", "18.200", "de 25.000 mudas",
        "Faltam 6.800 mudas", "13.350 de 20.000", "(35) 99988-7766"]) {
        assert.ok(textos.includes(t), `faltou escrever: ${t}`);
    }
    assert.ok(escritos.every(e => e.y > 0 && e.y < altura), "tudo dentro da imagem");

    const curta = dadosResumoRetirada({ venda, retirada: venda.retiradas[1], cliente: null, viveiro: {} });
    const { ctx: ctx2, escritos: e2 } = contextoFalso();
    const altura2 = desenharResumo(ctx2, curta, { desenhar: true });
    assert.ok(altura2 < altura, "uma linha só dá uma imagem mais curta");
    assert.ok(!e2.some(e => e.t === "Total"), "uma linha só: sem a linha do total");
    assert.ok(e2.some(e => e.t === "Resumo da retirada"), "sem nome do viveiro, o título fica no topo");

    // nome de variedade comprido quebra em duas linhas
    const longa = { ...curta, linhas: [{ produto: "Catuaí Amarelo IAC 62 de semente selecionada do lote especial", comoFoi: "", quantidade: "3.000" }] };
    const { ctx: ctx3, escritos: e3 } = contextoFalso();
    desenharResumo(ctx3, longa, { desenhar: true });
    const partes = e3.filter(e => /Catuaí Amarelo|semente|especial/.test(e.t));
    assert.ok(partes.length >= 2, "quebrou o nome em mais de uma linha");
});

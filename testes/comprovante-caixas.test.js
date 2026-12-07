process.env.TZ = "America/Sao_Paulo";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { montarComprovante, htmlComprovante, desenharPdf } from "../js/comprovante.js";

vm.runInThisContext(readFileSync(new URL("../vendor/jspdf.umd.min.js", import.meta.url), "utf8"));
const { jsPDF } = globalThis.jspdf;

// o dinheiro sai com espaço fixo (NBSP) entre "R$" e o número
const sem = x => String(x).replace(/ /g, " ");

const CATUAI = { produtoId: "e1", produto: "Catuaí Vermelho 144" };
const MUNDO = { produtoId: "e2", produto: "Mundo Novo 379" };
const cx = (cabe, produto, caixas, aluguelDia = 1) => ({ tipoId: cabe === 54 ? "t54" : "t45", cabe, aluguelDia, ...produto, caixas, quantidade: caixas * cabe });
const granel = (produto, quantidade) => ({ tipoId: null, ...produto, quantidade });
const retirada = (id, data, cargas, obs, criadoEm) => {
    const itens = new Map();
    cargas.forEach(c => {
        const atual = itens.get(c.produtoId);
        if (atual) atual.quantidade += c.quantidade;
        else itens.set(c.produtoId, { produtoId: c.produtoId, produto: c.produto, quantidade: c.quantidade });
    });
    return { id, data, itens: [...itens.values()], cargas, ...(obs ? { obs } : {}), criadoEm };
};

// a venda do desenho: Fazenda Santa Rita, quatro caminhões, caixas de 54 e de 45 e a granel no mesmo caminhão
const santaRita = (extra = {}) => ({
    id: "v9", clienteId: "c7", clienteNome: "Fazenda Santa Rita", data: "2026-10-20", valorPago: 10000, entregue: false,
    itens: [{ ...CATUAI, quantidade: 20000, valor: 22000 }, { ...MUNDO, quantidade: 5000, valor: 6000 }],
    retiradas: [
        retirada("r1", "2026-10-22", [cx(54, CATUAI, 50), cx(45, CATUAI, 30)], "Caminhão do Zé", 1),
        retirada("r2", "2026-10-29", [granel(CATUAI, 3000)], "", 2),
        retirada("r3", "2026-11-05", [cx(54, CATUAI, 60), cx(45, MUNDO, 50), granel(MUNDO, 750)], "Placa QRT-2C45", 3),
        retirada("r4", "2026-12-03", [cx(54, CATUAI, 40), cx(45, CATUAI, 20), cx(45, MUNDO, 30), granel(MUNDO, 500)], "", 4)
    ],
    ...extra
});
const cliente = { id: "c7", nome: "Fazenda Santa Rita", cidade: "Pouso Alto" };
const viveiro = { nome: "Viveiro Boa Muda", telefone: "(35) 99988-7766", pix: "viveiro@exemplo.com" };
const agora = new Date(2026, 11, 3, 10, 0);

test("comprovante com caixas: cada caminhão com o que foi em caixa e a granel", () => {
    const d = montarComprovante({ venda: santaRita(), cliente, viveiro, agora, vendas: [santaRita()] });
    assert.equal(d.retirada.detalhado, true);
    assert.deepEqual(d.retirada.grupos.map(g => [g.data, g.obs, g.linhas.map(l => `${l.produto} | ${l.comoFoi} | ${l.quantidade}`)]), [
        ["22/10/2026", "Caminhão do Zé", ["Catuaí Vermelho 144 | 50 caixas de 54 | 2.700", "Catuaí Vermelho 144 | 30 caixas de 45 | 1.350"]],
        ["29/10/2026", "", ["Catuaí Vermelho 144 | a granel | 3.000"]],
        ["05/11/2026", "Placa QRT-2C45", ["Catuaí Vermelho 144 | 60 caixas de 54 | 3.240", "Mundo Novo 379 | 50 caixas de 45 | 2.250", "Mundo Novo 379 | a granel | 750"]],
        ["03/12/2026", "", ["Catuaí Vermelho 144 | 40 caixas de 54 | 2.160", "Catuaí Vermelho 144 | 20 caixas de 45 | 900",
            "Mundo Novo 379 | 30 caixas de 45 | 1.350", "Mundo Novo 379 | a granel | 500"]]
    ]);
    assert.equal(d.retirada.resumo, "Já saíram 18.200 de 25.000 mudas; faltam 6.800.");
    // o total da venda é só das mudas
    assert.deepEqual([d.total, d.recebido, d.falta].map(sem), ["R$ 28.000,00", "R$ 10.000,00", "R$ 18.000,00"]);
});

test("comprovante com caixas: o aluguel vem à parte, por dia, do jeito do desenho", () => {
    const d = montarComprovante({ venda: santaRita(), cliente, viveiro, agora, vendas: [santaRita()] });
    const a = d.aluguel;
    assert.equal(a.aParte, "Cobrado à parte, fora do total da venda.");
    assert.equal(sem(a.nota), "R$ 1,00 por caixa por dia, do dia que sai até o dia que volta. Se volta no mesmo dia, conta 1 diária.");
    assert.equal(a.rotuloDias, "Dias até 03/12");
    assert.deepEqual(a.linhas.map(l => [l.saida, l.volta, l.caixas, l.dias, sem(l.valor)]), [
        ["22/10/2026", "", "50 de 54 e 30 de 45", "42", "R$ 3.360,00"],
        ["05/11/2026", "", "60 de 54 e 50 de 45", "28", "R$ 3.080,00"],
        ["03/12/2026", "", "40 de 54 e 50 de 45", "0", "R$ 0,00"]
    ]);
    assert.deepEqual([a.totalCaixas, sem(a.total), sem(a.recebido), sem(a.falta)], ["280 caixas", "R$ 6.440,00", "R$ 0,00", "R$ 6.440,00"]);
    assert.equal(sem(a.resumo), "Enquanto as 280 caixas estiverem com o cliente, o aluguel sobe R$ 280,00 por dia.");
});

test("comprovante com caixas: devolução dá baixa nas mais antigas do cliente, mesmo de outra venda", () => {
    const antiga = {
        id: "v1", clienteId: "c7", data: "2026-09-28", itens: [{ ...CATUAI, quantidade: 900, valor: 990 }],
        retiradas: [retirada("a1", "2026-10-01", [cx(45, CATUAI, 20)], "", 0)]
    };
    const comDevolucao = { ...cliente, devolucoes: [{ id: "d1", data: "2026-11-07", itens: [{ tipoId: "t54", caixas: 50 }, { tipoId: "t45", caixas: 30, quebradas: 2 }], criadoEm: 5 }] };
    const venda = santaRita({ aluguelPago: 1000 });
    const d = montarComprovante({ venda, cliente: comDevolucao, viveiro, agora, vendas: [antiga, venda] });
    const a = d.aluguel;
    assert.equal(a.rotuloDias, "Dias");
    // as 20 caixas de 45 da venda antiga voltam primeiro; desta venda voltam 50 de 54 e só 10 de 45
    assert.deepEqual(a.linhas.map(l => [l.saida, l.volta, l.caixas, l.dias, sem(l.valor)]), [
        ["22/10/2026", "voltaram em 07/11/2026", "50 de 54 e 10 de 45", "16", "R$ 960,00"],
        ["22/10/2026", "", "20 de 45", "42", "R$ 840,00"],
        ["05/11/2026", "", "60 de 54 e 50 de 45", "28", "R$ 3.080,00"],
        ["03/12/2026", "", "40 de 54 e 50 de 45", "0", "R$ 0,00"]
    ]);
    assert.deepEqual([a.totalCaixas, sem(a.total), sem(a.recebido), sem(a.falta)], ["280 caixas", "R$ 4.880,00", "R$ 1.000,00", "R$ 3.880,00"]);
    assert.equal(sem(a.resumo), "Enquanto as 220 caixas estiverem com o cliente, o aluguel sobe R$ 220,00 por dia.");

    // tudo voltou e foi pago
    const tudo = { ...cliente, devolucoes: [{ id: "d2", data: "2026-12-01", itens: [{ tipoId: "t54", caixas: 150 }, { tipoId: "t45", caixas: 150 }], criadoEm: 9 }] };
    const semR4 = santaRita({ retiradas: santaRita().retiradas.slice(0, 3) });
    // 22/10 a 01/12: 80 caixas × 40 dias; 05/11 a 01/12: 110 caixas × 26 dias
    const quitado = montarComprovante({ venda: { ...semR4, aluguelPago: 6060 }, cliente: tudo, viveiro, agora, vendas: [antiga, semR4] }).aluguel;
    assert.deepEqual([sem(quitado.total), sem(quitado.recebido), sem(quitado.falta)], ["R$ 6.060,00", "R$ 6.060,00", "R$ 0,00"]);
    assert.equal(quitado.resumo, "Todas as caixas já voltaram.");
});

test("comprovante sem caixas fica como antes; preços diferentes por tamanho aparecem na nota", () => {
    const semCaixas = {
        id: "v2", clienteId: "c7", data: "2026-10-20", valorPago: 0, entregue: false,
        itens: [{ ...CATUAI, quantidade: 1000, valor: 1100 }],
        retiradas: [{ id: "r1", data: "2026-10-22", itens: [{ ...CATUAI, quantidade: 400 }], obs: "Placa ABC", criadoEm: 1 }]
    };
    const d = montarComprovante({ venda: semCaixas, cliente, viveiro, agora, vendas: [semCaixas] });
    assert.equal(d.retirada.detalhado, false);
    assert.equal(d.aluguel, null);
    assert.deepEqual(d.retirada.linhas, [{ data: "22/10/2026", quantidade: "400", obs: "Placa ABC" }]);
    const h = String(htmlComprovante(d));
    assert.ok(!h.includes("Aluguel de caixas"));
    assert.ok(!h.includes("Como foi"));

    const precos = santaRita({ retiradas: [retirada("r1", "2026-11-23", [cx(54, CATUAI, 10, 1), cx(45, CATUAI, 10, 0.8)], "", 1)] });
    const n = montarComprovante({ venda: precos, cliente, viveiro, agora, vendas: [precos] }).aluguel;
    assert.equal(sem(n.nota), "R$ 1,00 por dia a caixa de 54 e R$ 0,80 a de 45, do dia que sai até o dia que volta. Se volta no mesmo dia, conta 1 diária.");
    assert.deepEqual(n.linhas.map(l => [l.caixas, l.dias, sem(l.valor)]), [["10 de 54 e 10 de 45", "10", "R$ 180,00"]]);

    // venda sem a lista de vendas (ex.: chamada antiga): conta só ela
    assert.equal(sem(montarComprovante({ venda: santaRita(), cliente, viveiro, agora }).aluguel.total), "R$ 6.440,00");
    // cliente apagado: as caixas continuam na conta
    assert.equal(sem(montarComprovante({ venda: santaRita(), cliente: null, viveiro, agora, vendas: [santaRita()] }).aluguel.total), "R$ 6.440,00");
});

test("HTML do comprovante com caixas: um bloco por caminhão e o quadro do aluguel", () => {
    const h = sem(String(htmlComprovante(montarComprovante({ venda: santaRita(), cliente, viveiro, agora, vendas: [santaRita()] }))));
    assert.ok(h.includes('class="comp-baixo comp-detalhado"'));
    assert.equal((h.match(/<tbody>/g) || []).length, 6, "as mudas, os 4 caminhões e o aluguel");
    assert.ok(h.includes('rowspan="4"'));
    assert.ok(/22\/10\/2026<span class="comp-obs">Caminhão do Zé<\/span>/.test(h));
    assert.ok(h.includes("Como foi"));
    assert.ok(h.includes("Pagamento das mudas"));
    assert.ok(h.includes("Aluguel de caixas"));
    assert.ok(h.includes("Falta receber"));
    assert.ok(h.includes("Cobrado à parte, fora do total da venda."));
    assert.ok(h.includes("Caixas emprestadas"));
    assert.ok(h.includes("R$ 1,00 por caixa por dia, do dia que sai até o dia que volta."));
    assert.ok(h.includes("Dias até 03/12"));
    assert.ok(h.includes("280 caixas"));
    assert.ok(h.includes("Total da venda"));
});

test("PDF com caixas: retiradas e aluguel saem, e vira a página quando é comprido", () => {
    const d = montarComprovante({ venda: santaRita(), cliente, viveiro, agora, vendas: [santaRita()] });
    const doc = desenharPdf(jsPDF, d, { compactar: false });
    const texto = Buffer.from(doc.output("arraybuffer")).toString("latin1");
    for (const trecho of ["Como foi", "50 caixas de 54", "a granel", "Caminh\xe3o do Z\xe9", "Pagamento das mudas", "Aluguel de caixas",
        "Falta receber", "Caixas emprestadas", "Dias at\xe9 03/12", "50 de 54 e 30 de 45", "6.440,00", "280 caixas", "28.000,00"]) {
        assert.ok(texto.includes(trecho), `falta no PDF: ${trecho}`);
    }
    // muitos caminhões: continua na outra página, com o cabeçalho da tabela de novo
    const muitos = santaRita({
        retiradas: Array.from({ length: 30 }, (_, i) => retirada("x" + i, `2026-11-${String(1 + (i % 28)).padStart(2, "0")}`,
            [cx(54, CATUAI, 2), cx(45, MUNDO, 2), granel(CATUAI, 10)], i % 3 ? "" : "Caminhão do Zé, placa QRT-2C45", i))
    });
    const doc2 = desenharPdf(jsPDF, montarComprovante({ venda: muitos, cliente, viveiro, agora, vendas: [muitos] }), { compactar: false });
    const paginas = doc2.getNumberOfPages();
    assert.ok(paginas >= 3, `30 caminhões e o aluguel não cabem em duas páginas (${paginas})`);
    const texto2 = Buffer.from(doc2.output("arraybuffer")).toString("latin1");
    assert.ok(texto2.includes(`P\xe1gina ${paginas} de ${paginas}`));
    assert.ok((texto2.match(/\(Como foi\)/g) || []).length >= 2, "o cabeçalho da tabela se repete na página nova");
    assert.ok(texto2.includes("Caixas emprestadas"));
});

test("comprovante: caixas que voltaram no mesmo dia aparecem com 1 diária", () => {
    const venda = santaRita({ retiradas: [retirada("r1", "2026-12-03", [cx(54, CATUAI, 100)], "", 1)] });
    const cli = { ...cliente, devolucoes: [{ id: "d1", data: "2026-12-03", itens: [{ tipoId: "t54", caixas: 100 }], criadoEm: 2 }] };
    const a = montarComprovante({ venda, cliente: cli, viveiro, agora, vendas: [venda] }).aluguel;
    assert.deepEqual(a.linhas.map(l => [l.saida, l.volta, l.caixas, l.dias, sem(l.valor)]), [["03/12/2026", "voltaram no mesmo dia", "100 de 54", "1", "R$ 100,00"]]);
    assert.equal(sem(a.total), "R$ 100,00");
    assert.equal(a.resumo, "Todas as caixas já voltaram.");
    const h = sem(String(htmlComprovante(montarComprovante({ venda, cliente: cli, viveiro, agora, vendas: [venda] }))));
    assert.ok(h.includes("voltaram no mesmo dia"));
    assert.ok(h.includes("Se volta no mesmo dia, conta 1 diária."));
});

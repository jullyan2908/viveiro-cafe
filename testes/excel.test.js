process.env.TZ = "America/Sao_Paulo";
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { montarPlanilha, gerarXlsx, nomeArquivoExcel } from "../js/excel.js";
import { normalizarBackup } from "../js/backup.js";

// a biblioteca é um script de navegador: carregamos num contexto isolado
const ctx = { console, TextDecoder, TextEncoder, Uint8Array, ArrayBuffer, Date, Math, JSON, Object, Array, String, Number, Error, Map, Set, Symbol, parseInt, parseFloat, isNaN, RegExp };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL("../vendor/xlsx.bundle.js", import.meta.url), "utf8"), ctx);
const XLSX = ctx.XLSX;

const dados = () => {
    const n = normalizarBackup(JSON.parse(readFileSync(new URL("./dados-legado.json", import.meta.url), "utf8")));
    // uma venda nova, com 2 variedades, cancelada, e um cliente na lixeira — nenhuma deve aparecer
    n.vendas.push({ id: "x1", clienteId: "c1", itens: [{ produtoId: "e1", produto: "Catuaí Vermelho IAC 144", quantidade: 10, valor: 20 }], valorPago: 20, data: "2026-11-06", criadoEm: 99, cancelada: true, entregue: false,
        retiradas: [{ id: "rx", data: "2026-11-06", itens: [{ produtoId: "e1", produto: "Catuaí Vermelho IAC 144", quantidade: 3 }], criadoEm: 1 }] });
    n.vendas.push({ id: "x2", clienteId: "c2", itens: [{ produtoId: "e1", produto: "Catuaí", quantidade: 10, valor: 20 }, { produtoId: "e3", produto: "Arara", quantidade: 5, valor: null }], valorPago: 0, data: "2026-11-07", criadoEm: 100, entregue: false, retirada: "2026-11-20",
        retiradas: [
            { id: "r2", data: "2026-11-09", itens: [{ produtoId: "e1", quantidade: 4 }, { produtoId: "e3", produto: "Arara", quantidade: 2 }], criadoEm: 3 },
            { id: "r1", data: "2026-11-08", itens: [{ produtoId: "e1", produto: "Catuaí", quantidade: 6 }], obs: "Placa ABC-1D23", criadoEm: 2 }
        ] });
    n.vendas.push({ id: "x3", clienteId: "c3", itens: [{ produtoId: "e2", produto: "Mundo Novo", quantidade: 50, valor: 100 }], valorPago: 100, data: "2026-11-07", criadoEm: 101, entregue: true, entregueEm: 5 });
    n.clientes.push({ id: "c9", nome: "Apagado", telefone: "", cidade: "", removido: true, removidoEm: 1 });
    return n;
};

const lerDeVolta = d => XLSX.read(gerarXlsx(XLSX, d), { type: "array" });
// (a biblioteca roda em outro contexto do Node: copiamos para arrays "normais" antes de comparar)
const linhas = (wb, nome) => JSON.parse(JSON.stringify(XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, raw: true })));

test("cinco abas, na ordem certa", () => {
    const wb = lerDeVolta(dados());
    assert.deepEqual([...wb.SheetNames], ["Clientes", "Estoque", "Vendas", "Itens vendidos", "Retiradas"]);
});

test("estilo de cabeçalho só na linha 1", () => {
    const wb = montarPlanilha(XLSX, dados());
    for (const nome of wb.SheetNames) {
        const ws = wb.Sheets[nome];
        assert.ok(ws.A1.s && ws.A1.s.fill, `${nome}: cabeçalho com estilo`);
        const ultima = XLSX.utils.decode_range(ws["!ref"]).e.r;
        for (let r = 1; r <= ultima; r++) {
            for (const col of ["A", "B", "C"]) {
                const cel = ws[col + (r + 1)];
                if (cel) assert.equal(cel.s, undefined, `${nome}!${col}${r + 1} não deveria ter estilo de cabeçalho`);
            }
        }
        assert.ok(ws["!autofilter"], `${nome}: filtro`);
    }
});

test("vendas: um pedido por linha, datas de verdade, cancelada e lixeira de fora", () => {
    const wb = lerDeVolta(dados());
    const v = linhas(wb, "Vendas");
    assert.deepEqual(v[0], ["Data", "Cliente", "Mudas", "Quantidade", "Valor", "Situação", "Valor pago", "Falta receber", "Entrega", "Retirado", "Falta retirar", "Retirada prevista"]);
    assert.equal(v.length, 1 + 7);                       // 5 antigas + x2 + x3; a cancelada (x1) não entra
    const doPedidoNovo = v.find(l => l[2] === "10 Catuaí, 5 Arara");
    assert.equal(doPedidoNovo[1], "Maria Aparecida Souza");
    assert.equal(doPedidoNovo[2], "10 Catuaí, 5 Arara");
    assert.equal(doPedidoNovo[3], 15);
    assert.equal(doPedidoNovo[4], "A definir");          // uma das variedades sem preço
    assert.equal(doPedidoNovo[5], "Preço a definir");
    assert.equal(doPedidoNovo[8], "A entregar");

    // as datas são números de série com formato de data (Excel ordena e filtra)
    const ws = wb.Sheets["Vendas"];
    assert.equal(ws.A2.t, "n");
    assert.equal(ws.A2.w, "02/10/2026");
    const linhaX2 = v.indexOf(doPedidoNovo) + 1;
    assert.equal(ws["L" + linhaX2].w, "20/11/2026");
    // 2026-10-02 em número de série do Excel
    assert.equal(ws.A2.v, 46297);
});

test("valores em reais são números (dá para somar no Excel)", () => {
    const wb = lerDeVolta(dados());
    const v = linhas(wb, "Vendas");
    const pagos = v.slice(1).map(l => l[6]);
    assert.ok(pagos.every(x => typeof x === "number"));
    assert.equal(pagos.reduce((a, b) => a + b, 0), 3000 + 800 + 0 + 500 + 240 + 0 + 100);
    assert.equal(v[2][4], 2250);       // total da venda parcial
    assert.equal(v[2][7], 1450);       // falta receber
});

test("itens vendidos: uma linha por variedade, com preço por muda", () => {
    const wb = lerDeVolta(dados());
    const i = linhas(wb, "Itens vendidos");
    assert.equal(i.length, 1 + 5 + 2 + 1);
    assert.deepEqual(i[1].slice(1), ["Sebastião Almeida", "Catuaí Vermelho IAC 144", 2000, 1.5, 3000]);
    assert.deepEqual(i.find(l => l[2] === "Arara" && l[3] === 5).slice(2), ["Arara", 5, "A definir", "A definir"]);
});

test("clientes (sem a lixeira) com quanto devem; estoque com situação", () => {
    const wb = lerDeVolta(dados());
    const c = linhas(wb, "Clientes");
    assert.deepEqual(c[0], ["Nome", "CPF/CNPJ", "Telefone", "Cidade", "Deve", "Contrato"]);
    assert.equal(c.length, 1 + 5);
    const maria = c.find(l => l[0] === "Maria Aparecida Souza");
    assert.equal(maria[4], 900);            // a venda reservada v3 (a nova x2 ainda não tem preço fechado)
    assert.equal(maria[5], "https://res.cloudinary.com/demo/contrato.pdf");
    const e = linhas(wb, "Estoque");
    assert.deepEqual(e.find(l => l[0] === "Arara"), ["Arara", 80, 100, "Baixo"]);
    assert.deepEqual(e.find(l => l[0] === "Topázio"), ["Topázio", 0, 100, "Zerado"]);
    assert.deepEqual(e.find(l => l[0] === "Mundo Novo"), ["Mundo Novo", 3400, 100, "Ok"]);
});

test("retiradas: quanto saiu e quanto falta em Vendas, e uma aba com cada caminhão", () => {
    const wb = lerDeVolta(dados());
    const v = linhas(wb, "Vendas");
    const x2 = v.find(l => l[2] === "10 Catuaí, 5 Arara");
    assert.deepEqual(x2.slice(8, 11), ["A entregar", 12, 3]);
    const x3 = v.find(l => l[2] === "50 Mundo Novo");
    assert.deepEqual(x3.slice(8, 11), ["Entregue", 50, 0]);      // entregue de uma vez, sem retiradas
    const antiga = v[1];
    assert.deepEqual([antiga[8] ?? "", antiga[9] ?? "", antiga[10] ?? ""], ["", "", ""]);   // antes do controle de entrega

    const r = linhas(wb, "Retiradas");
    assert.deepEqual(r[0], ["Data", "Cliente", "Variedade", "Quantidade", "Observação"]);
    assert.equal(r.length, 1 + 3);                       // a retirada da venda cancelada não entra
    assert.deepEqual(r.slice(1).map(l => [l[2], l[3], l[4] ?? ""]), [["Catuaí", 6, "Placa ABC-1D23"], ["Catuaí", 4, ""], ["Arara", 2, ""]]);
    const ws = wb.Sheets["Retiradas"];
    assert.equal(ws.A2.w, "08/11/2026");
});

test("nome do arquivo", () => {
    assert.equal(nomeArquivoExcel(new Date(2026, 10, 7)), "viveiro-cafe-2026-11-07.xlsx");
});

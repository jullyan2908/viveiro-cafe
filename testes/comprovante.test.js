process.env.TZ = "America/Sao_Paulo";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { cpfValido, cnpjValido, erroDocumento, formatarDocumento } from "../js/util.js";
import {
    validarViveiro, normalizarViveiro, montarComprovante, htmlComprovante, desenharPdf, codigoDaVenda, nomeArquivoComprovante
} from "../js/comprovante.js";
import { montarBackup, normalizarBackup } from "../js/backup.js";

// a biblioteca do PDF entra como no navegador (um script que cria "jspdf" no escopo global)
vm.runInThisContext(readFileSync(new URL("../vendor/jspdf.umd.min.js", import.meta.url), "utf8"));
const { jsPDF } = globalThis.jspdf;

const catuai = q => ({ produtoId: "e1", produto: "Catuaí Vermelho 144", quantidade: q });
const pedido = (extra = {}) => ({
    id: "4f7K2qXyZw", clienteId: "c7", clienteNome: "Fazenda Santa Rita", data: "2026-10-20", valorPago: 10000, entregue: false,
    itens: [{ produtoId: "e1", produto: "Catuaí Vermelho 144", quantidade: 25000, valor: 27500 }],
    retiradas: [
        { id: "r1", data: "2026-10-22", itens: [catuai(4000)], obs: "Caminhão do Zé", criadoEm: 1 },
        { id: "r2", data: "2026-10-29", itens: [catuai(3000)], criadoEm: 2 },
        { id: "r3", data: "2026-11-05", itens: [catuai(6000)], obs: "Placa QRT-2C45", criadoEm: 3 }
    ],
    ...extra
});
const cliente = { id: "c7", nome: "Fazenda Santa Rita", documento: "529.982.247-25", cidade: "Pouso Alto", telefone: "(35) 99700-1234" };
const viveiro = {
    nome: "Viveiro Boa Muda", documento: "12.ABC.345/01DE-35", inscricao: "001.234.567.00-89", renasem: "MG-00000/2026",
    endereco: "Estrada do Retiro, km 4", cidade: "Pouso Alto/MG", telefone: "(35) 99988-7766", pix: "viveiro@exemplo.com"
};
const agora = new Date(2026, 10, 30, 12, 45);

test("CPF e CNPJ, inclusive o CNPJ com letras (desde julho de 2026)", () => {
    assert.equal(cpfValido("529.982.247-25"), true);
    assert.equal(cpfValido("52998224725"), true);
    assert.equal(cpfValido("529.982.247-24"), false);
    assert.equal(cpfValido("111.111.111-11"), false);
    assert.equal(cnpjValido("00.000.000/0001-91"), true);          // numérico de sempre
    assert.equal(cnpjValido("12.ABC.345/01DE-35"), true);          // exemplo oficial do Serpro
    assert.equal(cnpjValido("12abc34501de35"), true);
    assert.equal(cnpjValido("12.ABC.345/01DE-36"), false);
    assert.equal(cnpjValido("00.000.000/0000-00"), false);
    assert.equal(erroDocumento(""), "");
    assert.equal(erroDocumento("529.982.247-24"), "Esse CPF não confere. Confira os números.");
    assert.equal(erroDocumento("12.ABC.345/01DE-36"), "Esse CNPJ não confere. Confira os números e as letras.");
    assert.equal(erroDocumento("1234"), "O CPF tem 11 números e o CNPJ tem 14 caracteres.");
    assert.equal(formatarDocumento("52998224725"), "529.982.247-25");
    assert.equal(formatarDocumento("12abc34501de35"), "12.ABC.345/01DE-35");
    assert.equal(formatarDocumento("00000000000191"), "00.000.000/0001-91");
});

test("dados do viveiro: só o nome é obrigatório; CPF/CNPJ e telefone são conferidos e formatados", () => {
    assert.equal(validarViveiro({}).erros.nome, "Informe o nome do viveiro");
    const r = validarViveiro({ nome: "  Viveiro   Boa Muda ", documento: "52998224725", telefone: "35999887766", pix: " chave@pix.com " });
    assert.equal(r.ok, true);
    assert.deepEqual(r.dados, {
        nome: "Viveiro Boa Muda", documento: "529.982.247-25", inscricao: "", renasem: "", endereco: "", cidade: "",
        telefone: "(35) 99988-7766", pix: "chave@pix.com"
    });
    const ruim = validarViveiro({ nome: "X", documento: "123", telefone: "123" });
    assert.equal(ruim.ok, false);
    assert.equal(ruim.erros.documento, "O CPF tem 11 números e o CNPJ tem 14 caracteres.");
    assert.equal(ruim.erros.telefone, "Informe o telefone com DDD (10 ou 11 números)");
    assert.equal(normalizarViveiro({ nome: "a".repeat(300) }).nome.length, 120);
    assert.deepEqual(normalizarViveiro(null), normalizarViveiro({}));
});

test("o comprovante do pedido grande: viveiro, cliente, mudas, pagamento, PIX e retiradas", () => {
    const d = montarComprovante({ venda: pedido(), cliente, viveiro, agora });
    assert.equal(d.codigo, "4F7K2Q");
    assert.deepEqual(d.emitido, { data: "30/11/2026", hora: "12:45" });
    assert.deepEqual(d.viveiro, {
        nome: "Viveiro Boa Muda",
        linhas: ["CPF/CNPJ 12.ABC.345/01DE-35", "Inscrição estadual de produtor 001.234.567.00-89", "RENASEM MG-00000/2026",
            "Estrada do Retiro, km 4, Pouso Alto/MG", "Telefone (35) 99988-7766"]
    });
    assert.deepEqual(d.cliente, { nome: "Fazenda Santa Rita", linhas: ["CPF/CNPJ 529.982.247-25", "Pouso Alto", "(35) 99700-1234"] });
    assert.equal(d.dataVenda, "20/10/2026");
    assert.equal(d.pagamento, "Parcial");
    assert.deepEqual(d.itens.map(i => [i.produto, i.quantidade, i.preco, i.valor].join(" | ").replace(/ /g, " ")),
        ["Catuaí Vermelho 144 | 25.000 | R$ 1,10 | R$ 27.500,00"]);
    assert.deepEqual([d.total, d.recebido, d.falta].map(x => x.replace(/ /g, " ")), ["R$ 27.500,00", "R$ 10.000,00", "R$ 17.500,00"]);
    assert.equal(d.pix, "viveiro@exemplo.com");
    assert.deepEqual(d.retirada.linhas, [
        { data: "22/10/2026", quantidade: "4.000", obs: "Caminhão do Zé" },
        { data: "29/10/2026", quantidade: "3.000", obs: "" },
        { data: "05/11/2026", quantidade: "6.000", obs: "Placa QRT-2C45" }
    ]);
    assert.equal(d.retirada.resumo, "Já saíram 13.000 de 25.000 mudas; faltam 12.000.");
    assert.equal(d.retirada.curto, "13.000 de 25.000 mudas");
    assert.equal(d.nomeArquivo, "comprovante-fazenda-santa-rita-2026-10-20.pdf");
});

test("comprovante: pago, sem preço, entregue de uma vez, venda antiga, duas variedades e cliente apagado", () => {
    // pago: sem PIX
    assert.equal(montarComprovante({ venda: pedido({ valorPago: 27500 }), cliente, viveiro, agora }).pix, "");
    // sem preço: "A definir" e nada de PIX
    const semPreco = montarComprovante({ venda: pedido({ itens: [{ produtoId: "e1", produto: "Catuaí", quantidade: 10, valor: null }], retiradas: [] }), cliente, viveiro, agora });
    assert.deepEqual([semPreco.total, semPreco.falta, semPreco.itens[0].preco, semPreco.pagamento, semPreco.pix], ["A definir", "A definir", "A definir", "Preço a definir", ""]);
    assert.equal(semPreco.retirada.resumo, "Nenhuma muda retirada ainda.");
    // retirada prevista
    assert.equal(montarComprovante({ venda: pedido({ retiradas: [], retirada: "2026-12-10" }), cliente, viveiro, agora }).retirada.resumo,
        "Nenhuma muda retirada ainda. Retirada prevista para 10/12/2026.");
    // entregue de uma vez
    const entregue = montarComprovante({ venda: pedido({ retiradas: [], entregue: true, entregueEm: new Date(2026, 9, 21, 9).getTime() }), cliente, viveiro, agora });
    assert.deepEqual([entregue.retirada.resumo, entregue.retirada.curto], ["Mudas entregues em 21/10/2026.", "Entregue"]);
    // venda de antes do controle de entrega: sem a parte das retiradas
    assert.equal(montarComprovante({ venda: pedido({ retiradas: undefined, entregue: undefined }), cliente, viveiro, agora }).retirada, null);
    // duas variedades: a observação diz o que saiu de cada uma
    const duas = montarComprovante({
        venda: pedido({
            itens: [{ produtoId: "e1", produto: "Catuaí Vermelho 144", quantidade: 100, valor: 110 }, { produtoId: "e2", produto: "Arara", quantidade: 50, valor: 70 }],
            retiradas: [{ id: "r1", data: "2026-10-22", itens: [catuai(60), { produtoId: "e2", quantidade: 50 }], obs: "Placa ABC", criadoEm: 1 }]
        }), cliente, viveiro, agora
    });
    assert.equal(duas.retirada.linhas[0].obs, "60 Catuaí Vermelho 144, 50 Arara. Placa ABC");
    assert.equal(duas.retirada.resumo, "Já saíram 110 de 150 mudas; faltam 40.");
    // tudo retirado
    const tudo = montarComprovante({ venda: pedido({ retiradas: [{ id: "r1", data: "2026-10-22", itens: [catuai(25000)], criadoEm: 1 }] }), cliente, viveiro, agora });
    assert.equal(tudo.retirada.resumo, "Todas as 25.000 mudas já foram retiradas.");
    // cliente apagado de vez: usa o nome guardado na venda
    const semCliente = montarComprovante({ venda: pedido(), cliente: null, viveiro, agora });
    assert.deepEqual(semCliente.cliente, { nome: "Fazenda Santa Rita", linhas: [] });
    assert.equal(codigoDaVenda(""), "SEM-NUMERO");
    assert.equal(nomeArquivoComprovante("Sítio São José & Filhos", "2026-01-02"), "comprovante-sitio-sao-jose-filhos-2026-01-02.pdf");
});

test("o HTML do comprovante escapa o que foi digitado e fecha com o rodapé", () => {
    const d = montarComprovante({ venda: pedido(), cliente: { ...cliente, nome: '<img src=x onerror="alert(1)">' }, viveiro, agora });
    const h = String(htmlComprovante(d));
    assert.ok(!h.includes("<img"), "nome do cliente vai escapado");
    assert.ok(h.includes("&lt;img"));
    assert.ok(h.includes("<strong>Comprovante de venda</strong>"), "rodapé diz Comprovante de venda");
    assert.ok(h.includes("Gerado pelo app Viveiro Café em 30/11/2026, às 12:45."));
    assert.ok(!h.includes("nota fiscal"), "o rodapé não fala em nota fiscal");
    assert.ok(h.includes("Para pagar o restante: PIX viveiro@exemplo.com"));
    assert.ok(h.includes("Já saíram 13.000 de 25.000 mudas; faltam 12.000."));
});

test("o PDF sai em A4, com os dados certos, e vira a página quando há muitas retiradas", () => {
    const d = montarComprovante({ venda: pedido(), cliente, viveiro, agora });
    const doc = desenharPdf(jsPDF, d, { compactar: false });
    const bytes = Buffer.from(doc.output("arraybuffer"));
    assert.equal(bytes.subarray(0, 5).toString("latin1"), "%PDF-");
    assert.equal(doc.getNumberOfPages(), 1);
    const [largura, altura] = [doc.internal.pageSize.getWidth(), doc.internal.pageSize.getHeight()].map(Math.round);
    assert.deepEqual([largura, altura], [595, 842]);
    const texto = bytes.toString("latin1");
    for (const trecho of ["Viveiro Boa Muda", "Comprovante de venda", "Fazenda Santa Rita", "27.500,00", "17.500,00", "Caminh\xe3o do Z\xe9",
        "viveiro@exemplo.com", "Gerado pelo app Viveiro Caf\xe9 em"]) {
        assert.ok(texto.includes(trecho), `falta no PDF: ${trecho}`);
    }
    assert.ok(!texto.includes("nota fiscal"), "o PDF não fala em nota fiscal");
    const muitas = pedido({
        retiradas: Array.from({ length: 40 }, (_, i) => ({ id: "x" + i, data: "2026-10-2" + (i % 9), itens: [catuai(100)], obs: i % 2 ? "" : "Caminhão do Zé, placa QRT-2C45", criadoEm: i }))
    });
    const doc2 = desenharPdf(jsPDF, montarComprovante({ venda: muitas, cliente, viveiro, agora }), { compactar: false });
    assert.ok(doc2.getNumberOfPages() >= 2, "40 retiradas não cabem numa página");
    const texto2 = Buffer.from(doc2.output("arraybuffer")).toString("latin1");
    assert.ok(texto2.includes(`P\xe1gina 1 de ${doc2.getNumberOfPages()}`));
    assert.ok(texto2.includes("continua\xe7\xe3o"), "páginas seguintes dizem que são continuação");
});

test("o backup leva os dados do viveiro e o CPF/CNPJ dos clientes", () => {
    const b = montarBackup({ clientes: [{ id: "c1", nome: "Ana", documento: "529.982.247-25" }], estoque: [], vendas: [], ajustes: [], viveiro }, new Date(2026, 10, 30));
    assert.equal(b.viveiro.nome, "Viveiro Boa Muda");
    assert.equal(montarBackup({ viveiro: { nome: "" } }).viveiro, undefined, "sem nome, o viveiro nem entra");
    const n = normalizarBackup(JSON.parse(JSON.stringify(b)));
    assert.equal(n.ok, true);
    assert.deepEqual(n.viveiro, normalizarViveiro(viveiro));
    assert.equal(n.clientes[0].documento, "529.982.247-25");
});

process.env.TZ = "America/Sao_Paulo";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    situacaoRetiradas, entregaVenda, faltaRetirar, mudasQueNaoSairam, valorRetirado, aRetirarPorProduto,
    validarRetirada, validarVenda, resumoDoPainel, mensagemRetirada, chaveItem, quantidadeDaRetirada,
    passaFiltroVenda
} from "../js/regras.js";

// pedido grande do exemplo: 25.000 Catuaí a R$ 1,10, sinal de R$ 10.000, e três caminhões
const ret = (id, data, itens, extra = {}) => ({ id, data, itens, criadoEm: Number(id.replace(/\D/g, "")) || 1, ...extra });
const catuai = q => ({ produtoId: "e1", produto: "Catuaí Vermelho 144", quantidade: q });
const arara = q => ({ produtoId: "e2", produto: "Arara", quantidade: q });

const pedido = (extra = {}) => ({
    id: "v1", clienteId: "c1", data: "2026-11-03", criadoEm: 1, valorPago: 10000, entregue: false,
    itens: [{ produtoId: "e1", produto: "Catuaí Vermelho 144", quantidade: 25000, valor: 27500 }],
    retiradas: [
        ret("r1", "2026-11-05", [catuai(4000)], { obs: "Caminhão do Zé" }),
        ret("r2", "2026-11-12", [catuai(3000)]),
        ret("r3", "2026-11-20", [catuai(6000)], { obs: "Placa QRT-2C45" })
    ],
    ...extra
});

const duasVariedades = (extra = {}) => ({
    id: "v2", clienteId: "c2", data: "2026-10-28", criadoEm: 2, valorPago: 21600, entregue: false,
    itens: [
        { produtoId: "e1", produto: "Catuaí Vermelho 144", quantidade: 12000, valor: 13200 },
        { produtoId: "e2", produto: "Arara", quantidade: 6000, valor: 8400 }
    ],
    retiradas: [ret("r1", "2026-11-02", [catuai(7000), arara(1000)])],
    ...extra
});

test("soma o que já saiu e o que falta, com a retirada mais nova primeiro", () => {
    const s = situacaoRetiradas(pedido());
    assert.equal(s.total, 25000);
    assert.equal(s.retirado, 13000);
    assert.equal(s.falta, 12000);
    assert.equal(s.excesso, 0);
    assert.deepEqual(s.retiradas.map(r => r.id), ["r3", "r2", "r1"]);
    assert.deepEqual(s.itens, [{ produtoId: "e1", produto: "Catuaí Vermelho 144", quantidade: 25000, retirado: 13000, falta: 12000 }]);
    assert.equal(quantidadeDaRetirada(s.retiradas[0]), 6000);
});

test("ignorarId deixa de fora a retirada que está sendo corrigida", () => {
    const s = situacaoRetiradas(pedido(), { ignorarId: "r3" });
    assert.equal(s.retirado, 7000);
    assert.equal(s.falta, 18000);
});

test("entrega: as retiradas mandam; sem elas vale a marcação de antes", () => {
    assert.equal(entregaVenda(pedido()), "pendente");
    const completo = pedido({ retiradas: [...pedido().retiradas, ret("r4", "2026-11-27", [catuai(12000)])] });
    assert.equal(entregaVenda(completo), "entregue");
    // mesmo com a marcação antiga dizendo "não entregue", o que vale é o que saiu
    assert.equal(entregaVenda({ ...completo, entregue: false }), "entregue");
    // aumentou a venda depois de tudo retirado: volta a ter o que entregar
    assert.equal(entregaVenda({ ...completo, itens: [{ ...completo.itens[0], quantidade: 26000 }] }), "pendente");
    // sem retiradas: como antes
    assert.equal(entregaVenda({ ...pedido(), retiradas: [] }), "pendente");
    assert.equal(entregaVenda({ ...pedido(), retiradas: undefined, entregue: true }), "entregue");
    assert.equal(entregaVenda({ ...pedido(), retiradas: undefined, entregue: undefined }), "nao_controlada");
    // lixo no campo não quebra nada
    assert.equal(entregaVenda({ ...pedido(), retiradas: "x", entregue: false }), "pendente");
    assert.equal(entregaVenda({ ...pedido(), retiradas: [null, 3, { itens: "x" }], entregue: false }), "pendente");
});

test("o filtro A entregar inclui a venda retirada só em parte", () => {
    assert.equal(passaFiltroVenda(pedido(), "a_entregar"), true);
    const completo = pedido({ retiradas: [ret("r9", "2026-11-27", [catuai(25000)])] });
    assert.equal(passaFiltroVenda(completo, "a_entregar"), false);
});

test("duas variedades: cada uma tem o seu saldo", () => {
    const s = situacaoRetiradas(duasVariedades());
    assert.equal(s.retirado, 8000);
    assert.equal(s.falta, 10000);
    assert.deepEqual(s.itens.map(i => [i.produto, i.retirado, i.falta]), [["Catuaí Vermelho 144", 7000, 5000], ["Arara", 1000, 5000]]);
});

test("variedade sem id (venda antiga) é ligada pelo nome", () => {
    const v = {
        id: "v", data: "2026-01-01", entregue: false,
        itens: [{ produtoId: null, produto: "Bourbon Amarelo", quantidade: 100, valor: null }],
        retiradas: [ret("r1", "2026-01-02", [{ produtoId: null, produto: "bourbon  amarelo", quantidade: 40 }])]
    };
    assert.equal(chaveItem(v.itens[0]), "nome:bourbon amarelo");
    assert.equal(situacaoRetiradas(v).falta, 60);
});

test("retirada a mais (dois aparelhos ao mesmo tempo) aparece como excesso e não deixa falta negativa", () => {
    const v = pedido({ retiradas: [ret("r1", "2026-11-05", [catuai(20000)]), ret("r2", "2026-11-05", [catuai(8000)])] });
    const s = situacaoRetiradas(v);
    assert.equal(s.falta, 0);
    assert.equal(s.excesso, 3000);
    assert.equal(entregaVenda(v), "entregue");
});

test("falta retirar: só vendas ativas e controladas", () => {
    assert.equal(faltaRetirar(pedido()), 12000);
    assert.equal(faltaRetirar(pedido({ cancelada: true })), 0);
    assert.equal(faltaRetirar(pedido({ retiradas: undefined, entregue: undefined })), 0);
    assert.equal(faltaRetirar(pedido({ retiradas: undefined, entregue: true })), 0);
    assert.equal(faltaRetirar(pedido({ retiradas: undefined })), 25000);
});

test("cancelar devolve ao estoque só o que não saiu", () => {
    assert.deepEqual(mudasQueNaoSairam(pedido()), [{ produtoId: "e1", produto: "Catuaí Vermelho 144", quantidade: 12000 }]);
    assert.deepEqual(mudasQueNaoSairam(duasVariedades()).map(i => i.quantidade), [5000, 5000]);
    // sem retiradas, volta tudo (como antes)
    assert.deepEqual(mudasQueNaoSairam(pedido({ retiradas: [] })).map(i => i.quantidade), [25000]);
    // tudo retirado: nada volta
    assert.deepEqual(mudasQueNaoSairam(pedido({ retiradas: [ret("r1", "2026-11-05", [catuai(25000)])] })), []);
});

test("valor do que já saiu, pelo preço combinado", () => {
    assert.equal(valorRetirado(pedido()), 14300);
    assert.equal(valorRetirado(duasVariedades()), 7000 * 1.1 + 1000 * 1.4);
    assert.equal(valorRetirado(pedido({ itens: [{ produtoId: "e1", produto: "Catuaí", quantidade: 25000, valor: null }] })), null);
});

test("painel conta as mudas que ainda faltam sair, não a venda inteira", () => {
    const r = resumoDoPainel({ vendas: [pedido(), duasVariedades(), pedido({ id: "v3", retiradas: undefined, entregue: true })] });
    assert.equal(r.aEntregar, 2);
    assert.equal(r.mudasAEntregar, 12000 + 10000);
    const m = aRetirarPorProduto([pedido(), duasVariedades(), pedido({ id: "v4", cancelada: true })]);
    assert.equal(m.get("e1"), 12000 + 5000);
    assert.equal(m.get("e2"), 5000);
});

test("validar retirada: o caminho feliz, com número escrito do jeito brasileiro", () => {
    const r = validarRetirada(pedido(), { quantidades: { "id:e1": "4.000" }, data: "2026-11-27", obs: "  Placa   ABC-1D23 " });
    assert.equal(r.ok, true);
    assert.equal(r.soma, 4000);
    assert.deepEqual(r.depois, { total: 25000, retirado: 17000, falta: 8000 });
    assert.deepEqual(r.dados, { data: "2026-11-27", itens: [catuai(4000)], obs: "Placa ABC-1D23" });
    // sem observação o campo nem vai para o banco
    assert.equal("obs" in validarRetirada(pedido(), { quantidades: { "id:e1": "4000" }, data: "2026-11-27" }).dados, false);
});

test("validar retirada: não deixa passar do que falta", () => {
    const r = validarRetirada(pedido(), { quantidades: { "id:e1": "12.001" }, data: "2026-11-27" });
    assert.equal(r.ok, false);
    assert.equal(r.erros.itens["id:e1"], "Faltam só 12.000 mudas");
    const umaSo = pedido({ retiradas: [ret("r1", "2026-11-05", [catuai(24999)])] });
    assert.equal(validarRetirada(umaSo, { quantidades: { "id:e1": "2" }, data: "2026-11-27" }).erros.itens["id:e1"], "Falta só 1 muda");
    assert.equal(validarRetirada(umaSo, { quantidades: { "id:e1": "1" }, data: "2026-11-27" }).depois.falta, 0);
});

test("validar retirada: vazio, texto, decimal e data", () => {
    assert.equal(validarRetirada(pedido(), { quantidades: {}, data: "2026-11-27" }).erros.itens["id:e1"], "Informe quantas mudas saíram");
    assert.equal(validarRetirada(pedido(), { quantidades: { "id:e1": "0" }, data: "2026-11-27" }).erros.itens["id:e1"], "Informe quantas mudas saíram");
    assert.equal(validarRetirada(pedido(), { quantidades: { "id:e1": "muitas" }, data: "2026-11-27" }).erros.itens["id:e1"], "Informe um número inteiro de mudas");
    assert.equal(validarRetirada(pedido(), { quantidades: { "id:e1": "10,5" }, data: "2026-11-27" }).erros.itens["id:e1"], "Informe um número inteiro de mudas");
    assert.equal(validarRetirada(pedido(), { quantidades: { "id:e1": "10" }, data: "" }).erros.data, "Informe a data da retirada");
    assert.equal(validarRetirada(pedido(), { quantidades: { "id:e1": "10" }, data: "2026-11-01" }).erros.data, "A retirada não pode ser antes da venda (03/11/2026)");
});

test("validar retirada: duas variedades, uma em branco", () => {
    const r = validarRetirada(duasVariedades(), { quantidades: { "id:e1": "3.000", "id:e2": "" }, data: "2026-11-27" });
    assert.equal(r.ok, true);
    assert.deepEqual(r.dados.itens, [catuai(3000)]);
    assert.deepEqual(r.depois, { total: 18000, retirado: 11000, falta: 7000 });
    const passou = validarRetirada(duasVariedades(), { quantidades: { "id:e1": "3.000", "id:e2": "5.001" }, data: "2026-11-27" });
    assert.equal(passou.ok, false);
    assert.equal(passou.erros.itens["id:e2"], "Faltam só 5.000 mudas");
    assert.equal(passou.soma, 3000);   // o resumo ao vivo ainda mostra o que é válido
});

test("validar retirada: ao corrigir, a própria retirada não conta no limite", () => {
    const v = pedido();
    const r3 = v.retiradas[2];
    // 6.000 → 18.000 só é possível porque os 6.000 antigos voltam a "faltar"
    const r = validarRetirada(v, { quantidades: { "id:e1": "18000" }, data: "2026-11-20", editando: r3 });
    assert.equal(r.ok, true);
    assert.deepEqual(r.depois, { total: 25000, retirado: 25000, falta: 0 });
    assert.equal(validarRetirada(v, { quantidades: { "id:e1": "18001" }, data: "2026-11-20", editando: r3 }).erros.itens["id:e1"], "Faltam só 18.000 mudas");
});

test("editar venda com retiradas: não pode ficar com menos do que já saiu nem tirar a variedade", () => {
    const v = duasVariedades();
    const base = {
        clienteId: "c2", entrada: "21600", data: "2026-10-28",
        estoque: [{ id: "e1", nome: "Catuaí Vermelho 144", quantidade: 100000 }, { id: "e2", nome: "Arara", quantidade: 100000 }],
        clientes: [{ id: "c2", nome: "Cooperativa Serra Verde" }],
        itensAntigos: v.itens, retiradas: v.retiradas
    };
    const igual = validarVenda({ ...base, itens: [{ produtoId: "e1", quantidade: "12000", preco: "1,10" }, { produtoId: "e2", quantidade: "6000", preco: "1,40" }] });
    assert.equal(igual.ok, true);
    const menos = validarVenda({ ...base, itens: [{ produtoId: "e1", quantidade: "6999", preco: "1,10" }, { produtoId: "e2", quantidade: "6000", preco: "1,40" }] });
    assert.equal(menos.ok, false);
    assert.equal(menos.erros.itens[0].quantidade, "Já saíram 7.000 mudas desta variedade");
    const semArara = validarVenda({ ...base, entrada: "", itens: [{ produtoId: "e1", quantidade: "12000", preco: "1,10" }] });
    assert.equal(semArara.ok, false);
    assert.equal(semArara.erros.geral, "Já saíram mudas de Arara: essa variedade não pode sair da venda.");
    // venda sem retiradas continua livre
    const livre = validarVenda({ ...base, retiradas: [], entrada: "", itens: [{ produtoId: "e1", quantidade: "10", preco: "1,10" }] });
    assert.equal(livre.ok, true);
});

test("mensagem de WhatsApp com o resumo da retirada", () => {
    const cliente = { nome: "José Carlos da Silva" };
    const v = pedido();
    assert.equal(mensagemRetirada(cliente, v, v.retiradas[2]),
        "Olá, José! Registrei a retirada de 6.000 Catuaí Vermelho 144 em 20/11. Até agora saíram 13.000 de 25.000 mudas; faltam 12.000.");
    const completo = pedido({ retiradas: [...v.retiradas, ret("r4", "2026-11-27", [catuai(12000)])] });
    assert.equal(mensagemRetirada(cliente, completo, completo.retiradas[3]),
        "Olá, José! Registrei a retirada de 12.000 Catuaí Vermelho 144 em 27/11. Com ela, as 25.000 mudas foram todas retiradas. Obrigado!");
    const d = duasVariedades();
    assert.equal(mensagemRetirada({ nome: "" }, d, d.retiradas[0]),
        "Olá! Registrei a retirada de 7.000 Catuaí Vermelho 144, 1.000 Arara em 02/11. Até agora saíram 8.000 de 18.000 mudas; faltam 10.000.");
});

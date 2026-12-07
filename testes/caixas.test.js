process.env.TZ = "America/Sao_Paulo";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    configCaixas, tiposAtivos, usaCaixas, nomeTipo, descricaoCargas, descricaoCarga, itensDasCargas, caixasDasCargas,
    lotesDeVendas, alocarDevolucoes, situacaoCaixasCliente, aluguelDaVenda, aluguelDoCliente, estoqueCaixas,
    clientesAtrasados, validarTipos, validarCarga, validarDevolucao, validarRecebimentoAluguel, repartirRecebimento,
    mensagemPedirCaixas, linhasDaRetirada, juntarComE, descricaoPorCabe, quebradasPorTipo,
    alugueisDoCliente, contaDoAluguel, aluguelEmAbertoDoCliente, validarAluguelCaixas, descricaoCaixas, pagoDoAluguel
} from "../js/caixas.js";
import { dinheiro } from "../js/util.js";

const HOJE = "2026-12-03";
const cfg = configCaixas({
    caixas: {
        tipos: [
            { id: "t45", cabe: 45, total: 500, totalEm: 1, aluguelDia: 1, criadoEm: 1 },
            { id: "t54", cabe: 54, total: 300, totalEm: 1, aluguelDia: 1, criadoEm: 1 }
        ],
        avisoDias: 30
    }
});

const caixa = (tipoId, cabe, produtoId, produto, caixas, quantidade) => ({ tipoId, cabe, aluguelDia: 1, produtoId, produto, caixas, quantidade });
const granel = (produtoId, produto, quantidade) => ({ tipoId: null, produtoId, produto, quantidade });
const CAT = ["e1", "Catuaí Vermelho 144"];
const MN = ["e2", "Mundo Novo 379"];

// o exemplo do desenho: 25.000 mudas, quatro caminhões, caixas de 54 e de 45
const santaRita = (extra = {}) => ({
    id: "v9", clienteId: "c7", clienteNome: "Fazenda Santa Rita", data: "2026-10-20", criadoEm: 9, valorPago: 10000, entregue: false,
    itens: [
        { produtoId: "e1", produto: "Catuaí Vermelho 144", quantidade: 20000, valor: 22000 },
        { produtoId: "e2", produto: "Mundo Novo 379", quantidade: 5000, valor: 6000 }
    ],
    retiradas: [
        { id: "r1", data: "2026-10-22", criadoEm: 1, obs: "Caminhão do Zé", itens: [{ produtoId: "e1", produto: CAT[1], quantidade: 4050 }],
            cargas: [caixa("t54", 54, ...CAT, 50, 2700), caixa("t45", 45, ...CAT, 30, 1350)] },
        { id: "r2", data: "2026-10-29", criadoEm: 2, itens: [{ produtoId: "e1", produto: CAT[1], quantidade: 3000 }], cargas: [granel(...CAT, 3000)] },
        { id: "r3", data: "2026-11-05", criadoEm: 3, obs: "Placa QRT-2C45",
            itens: [{ produtoId: "e1", produto: CAT[1], quantidade: 3240 }, { produtoId: "e2", produto: MN[1], quantidade: 3000 }],
            cargas: [caixa("t54", 54, ...CAT, 60, 3240), caixa("t45", 45, ...MN, 50, 2250), granel(...MN, 750)] },
        { id: "r4", data: "2026-12-03", criadoEm: 4,
            itens: [{ produtoId: "e1", produto: CAT[1], quantidade: 3060 }, { produtoId: "e2", produto: MN[1], quantidade: 1850 }],
            cargas: [caixa("t54", 54, ...CAT, 40, 2160), caixa("t45", 45, ...CAT, 20, 900), caixa("t45", 45, ...MN, 30, 1350), granel(...MN, 500)] }
    ],
    ...extra
});
const clienteSR = (extra = {}) => ({ id: "c7", nome: "Fazenda Santa Rita", telefone: "35997001234", ...extra });

const vendaSimples = (id, clienteId, data, tipoId, cabe, n, extra = {}) => ({
    id, clienteId, data, criadoEm: 1, valorPago: 0, entregue: true,
    itens: [{ produtoId: "e1", produto: CAT[1], quantidade: n * cabe, valor: n * cabe }],
    retiradas: [{ id: "r" + id, data, criadoEm: 1, itens: [{ produtoId: "e1", produto: CAT[1], quantidade: n * cabe }], cargas: [caixa(tipoId, cabe, ...CAT, n, n * cabe)] }],
    ...extra
});

test("tipos de caixa: lê o que está no meta, da maior para a menor, e ignora lixo", () => {
    assert.deepEqual(tiposAtivos(cfg).map(t => t.id), ["t54", "t45"]);
    assert.equal(nomeTipo(cfg.tipos[0]), "Caixa de 45");
    assert.equal(usaCaixas(cfg), true);
    assert.equal(usaCaixas(configCaixas(null)), false);
    assert.equal(configCaixas({}).avisoDias, 30);
    const sujo = configCaixas({ caixas: { tipos: [null, { id: "x", cabe: 0 }, { id: "y", cabe: "40", total: -3, aluguelDia: "abc" }, { cabe: 10 }], avisoDias: 0 } });
    assert.deepEqual(sujo.tipos.map(t => [t.id, t.cabe, t.total, t.aluguelDia]), [["y", 40, 0, 0]]);
    assert.equal(sujo.avisoDias, 30);
});

test("descreve o caminhão somando as caixas por tamanho", () => {
    const r4 = santaRita().retiradas[3];
    assert.equal(descricaoCargas(r4.cargas), "40 cx de 54, 50 cx de 45 e 500 a granel");
    assert.equal(descricaoCargas(r4.cargas, { abreviar: false }), "40 caixas de 54, 50 caixas de 45 e 500 a granel");
    assert.equal(descricaoCarga(r4.cargas[0]), "40 caixas de 54");
    assert.equal(descricaoCarga(r4.cargas[3]), "a granel");
    assert.equal(caixasDasCargas(r4.cargas), 90);
    assert.deepEqual(itensDasCargas(r4.cargas), [
        { produtoId: "e1", produto: CAT[1], quantidade: 3060 },
        { produtoId: "e2", produto: MN[1], quantidade: 1850 }
    ]);
    assert.equal(juntarComE(["a"]), "a");
    assert.equal(juntarComE(["a", "b", "c"]), "a, b e c");
    assert.equal(descricaoPorCabe(new Map([[45, 30], [54, 50]])), "50 de 54 e 30 de 45");
});

test("situação do cliente: quantas caixas estão com ele, há quantos dias e o aluguel até hoje", () => {
    const sit = situacaoCaixasCliente([santaRita()], clienteSR(), HOJE);
    assert.equal(sit.comCliente, 280);
    assert.equal(sit.porTipo.get("t54"), 150);
    assert.equal(sit.porTipo.get("t45"), 130);
    assert.deepEqual(sit.maisAntiga, { data: "2026-10-22", dias: 42 });
    assert.equal(sit.aluguelAteHoje, 6440);   // 80 × 42 + 110 × 28 + 90 × 0
    assert.equal(sit.porDia, 280);
    assert.deepEqual(sit.abertas.map(a => [a.data, a.caixas, a.dias]), [["2026-10-22", 80, 42], ["2026-11-05", 110, 28], ["2026-12-03", 90, 0]]);
    assert.equal(descricaoPorCabe(sit.porCabe), "150 de 54 e 130 de 45");
});

test("aluguel da venda: separado das mudas, com o que já foi recebido", () => {
    const v = santaRita({ aluguelPago: 1000 });
    const sit = situacaoCaixasCliente([v], clienteSR(), HOJE);
    const a = aluguelDaVenda(v, sit);
    assert.equal(a.temCaixas, true);
    assert.equal(a.aluguel, 6440);
    assert.equal(a.pago, 1000);
    assert.equal(a.falta, 5440);
    assert.equal(a.porDia, 280);
    assert.deepEqual(a.linhas.map(l => [l.saida, l.volta, l.caixas, l.dias, l.valor]), [
        ["2026-10-22", null, 80, 42, 3360], ["2026-11-05", null, 110, 28, 3080], ["2026-12-03", null, 90, 0, 0]
    ]);
    const semCaixas = { id: "v2", clienteId: "c7", itens: [], aluguelPago: 0 };
    assert.equal(aluguelDaVenda(semCaixas, sit).temCaixas, false);
    assert.deepEqual(aluguelDoCliente([v, semCaixas], clienteSR(), sit), { aluguel: 6440, pago: 1000, falta: 5440, porDia: 280 });
});

test("devolução dá baixa nas mais antigas do tipo e o aluguel delas para de contar", () => {
    const cliente = clienteSR({ devolucoes: [{ id: "d1", data: "2026-11-15", criadoEm: 5, itens: [{ tipoId: "t45", caixas: 30, quebradas: 0 }] }] });
    const sit = situacaoCaixasCliente([santaRita()], cliente, HOJE);
    assert.equal(sit.porTipo.get("t45"), 100);
    assert.equal(sit.comCliente, 250);
    // as 30 de 45 de 22/10 voltaram em 15/11: 24 dias
    const voltaram = sit.porcoes.filter(p => p.devolvidaEm);
    assert.deepEqual(voltaram.map(p => [p.lote.data, p.lote.tipoId, p.caixas, p.dias, p.valor]), [["2026-10-22", "t45", 30, 24, 720]]);
    assert.equal(sit.aluguelAteHoje, 50 * 42 + 720 + 110 * 28);
    // a mais antiga continua sendo 22/10: ainda há 50 caixas de 54 daquele dia
    assert.equal(sit.maisAntiga.data, "2026-10-22");
});

test("devolução vale entre vendas diferentes do mesmo cliente, da mais antiga para a mais nova", () => {
    const a = vendaSimples("va", "c1", "2026-11-01", "t45", 45, 10);
    const b = vendaSimples("vb", "c1", "2026-11-10", "t45", 45, 10);
    const cliente = { id: "c1", nome: "João", devolucoes: [{ id: "d1", data: "2026-11-20", criadoEm: 1, itens: [{ tipoId: "t45", caixas: 15 }] }] };
    const sit = situacaoCaixasCliente([b, a], cliente, "2026-11-30");
    assert.equal(sit.comCliente, 5);
    assert.equal(sit.porVenda.get("va").comCliente, 0);
    assert.equal(sit.porVenda.get("vb").comCliente, 5);
    // va: 10 × 19 dias; vb: 5 × 10 dias (voltaram) + 5 × 20 dias (ainda lá)
    assert.equal(sit.porVenda.get("va").aluguel, 190);
    assert.equal(sit.porVenda.get("vb").aluguel, 150);
});

test("voltou no mesmo dia conta 1 diária; devolver a mais vira sobra; venda na lixeira não conta", () => {
    const v = vendaSimples("v1", "c1", "2026-12-01", "t54", 54, 10);
    const cliente = { id: "c1", devolucoes: [{ id: "d1", data: "2026-12-01", criadoEm: 1, itens: [{ tipoId: "t54", caixas: 12 }] }] };
    const sit = situacaoCaixasCliente([v], cliente, HOJE);
    assert.equal(sit.comCliente, 0);
    assert.equal(sit.aluguelAteHoje, 10, "10 caixas × 1 diária");
    assert.equal(sit.sobra, 2);
    assert.equal(situacaoCaixasCliente([{ ...v, removido: true }], { id: "c1" }, HOJE).teveCaixas, false);
    const { porcoes } = alocarDevolucoes(lotesDeVendas([v]), []);
    assert.equal(porcoes.length, 1);
});

test("visão geral: caixas por tipo, no viveiro, com clientes e aluguel a receber", () => {
    const vendas = [
        santaRita(),
        vendaSimples("v10", "c8", "2026-11-18", "t45", 45, 40),
        vendaSimples("v11", "c9", "2026-11-24", "t54", 54, 60),
        vendaSimples("v12", "c10", "2026-12-01", "t45", 45, 30)
    ];
    const clientes = [clienteSR(), { id: "c8", nome: "Sítio Três Irmãos" }, { id: "c9", nome: "Cooperativa Serra Verde" }, { id: "c10", nome: "João Batista Lima" }];
    const e = estoqueCaixas(cfg, vendas, clientes, HOJE);
    assert.deepEqual(e.tipos.map(t => [t.nome, t.total, t.fora, t.noViveiro]), [["Caixa de 54", 300, 210, 90], ["Caixa de 45", 500, 200, 300]]);
    assert.equal(e.total, 800);
    assert.equal(e.fora, 410);
    assert.equal(e.noViveiro, 390);
    assert.equal(e.aluguelFalta, 7640);
    assert.equal(e.porDia, 410);
    assert.deepEqual(e.clientes.map(x => [x.cliente.nome, x.sit.comCliente, x.sit.maisAntiga.dias, x.aluguel.falta]), [
        ["Fazenda Santa Rita", 280, 42, 6440], ["Sítio Três Irmãos", 40, 15, 600], ["Cooperativa Serra Verde", 60, 9, 540], ["João Batista Lima", 30, 2, 60]
    ]);
    assert.deepEqual(clientesAtrasados(e, 30).map(x => x.cliente.nome), ["Fazenda Santa Rita"]);
});

test("as que voltam quebradas saem do total, só depois de o total ser informado", () => {
    const vendas = [santaRita()];
    const clientes = [clienteSR({ devolucoes: [{ id: "d1", data: "2026-12-03", criadoEm: 50, itens: [{ tipoId: "t45", caixas: 30, quebradas: 2 }] }] })];
    assert.equal(quebradasPorTipo(cfg, clientes).get("t45"), 2);
    const e = estoqueCaixas(cfg, vendas, clientes, HOJE);
    assert.deepEqual(e.tipos.map(t => [t.total, t.fora, t.noViveiro]), [[300, 150, 150], [498, 100, 398]]);
    // total informado de novo depois da quebra: a quebra já está contada
    const cfg2 = configCaixas({ caixas: { tipos: [{ id: "t45", cabe: 45, total: 480, totalEm: 60, aluguelDia: 1 }] } });
    assert.equal(estoqueCaixas(cfg2, vendas, clientes, HOJE).tipos[0].total, 480);
});

test("cliente apagado de vez continua aparecendo se estiver com caixas", () => {
    const e = estoqueCaixas(cfg, [vendaSimples("v1", "sumiu", "2026-11-30", "t45", 45, 5, { clienteNome: "Fulano" })], [], HOJE);
    assert.equal(e.clientes.length, 1);
    assert.equal(e.clientes[0].cliente.nome, "Fulano");
    assert.equal(e.fora, 5);
});

test("validar ajustes: tipo novo, tamanho repetido, total menor que o que está fora e tipo tirado", () => {
    const linhas = [
        { id: "t54", cabe: "54", total: "300", aluguel: "1,00" },
        { id: "", cabe: "60", total: "100", aluguel: "1,50" }
    ];
    const r = validarTipos(linhas, { atuais: cfg.tipos, foraPorTipo: new Map([["t54", 210]]), totalAtual: new Map([["t54", 300]]), aviso: "30", agora: 99, novoId: () => "novo" });
    assert.equal(r.ok, true);
    const [t54, novo, t45] = r.dados.tipos;
    assert.deepEqual(t54, { id: "t54", cabe: 54, total: 300, totalEm: 1, aluguelDia: 1, criadoEm: 1 });
    assert.deepEqual(novo, { id: "novo", cabe: 60, total: 100, totalEm: 99, aluguelDia: 1.5, criadoEm: 99 });
    assert.equal(t45.removido, true);

    const ruim = validarTipos([
        { id: "t54", cabe: "54", total: "200", aluguel: "" },
        { id: "", cabe: "54", total: "x", aluguel: "-1" }
    ], { atuais: cfg.tipos, foraPorTipo: new Map([["t54", 210], ["t45", 200]]), aviso: "0" });
    assert.equal(ruim.ok, false);
    assert.equal(ruim.erros[0].total, "210 caixas estão com clientes");
    assert.equal(ruim.erros[0].aluguel, "Informe o aluguel (pode ser 0)");
    assert.equal(ruim.erros[1].cabe, "Já existe uma caixa de 54");
    assert.equal(ruim.erros[1].total, "Informe quantas caixas você tem");
    assert.equal(ruim.erroAviso, "Informe de 1 a 365 dias");
    assert.match(ruim.erroGeral, /caixa de 45: 200 caixas ainda estão com clientes/);

    // total mudado: começa a contar as quebradas a partir de agora
    const mudou = validarTipos([{ id: "t45", cabe: "45", total: "480", aluguel: "0" }], { atuais: cfg.tipos.filter(t => t.id === "t45"), totalAtual: new Map([["t45", 498]]), aviso: "15", agora: 77 });
    assert.deepEqual([mudou.dados.tipos[0].total, mudou.dados.tipos[0].totalEm, mudou.dados.tipos[0].aluguelDia, mudou.dados.avisoDias], [480, 77, 0, 15]);
});

test("validar linha do caminhão: caixas, mudas sugeridas, limites e a granel", () => {
    const tipos = tiposAtivos(cfg);
    const produtos = [{ chave: "id:e1", produtoId: "e1", produto: CAT[1], falta: 7550 }, { chave: "id:e2", produtoId: "e2", produto: MN[1], falta: 2000 }];
    const noViveiro = new Map([["t54", 90], ["t45", 350]]);
    const ok = validarCarga({ forma: "t45", chave: "id:e1", caixas: "20", mudas: "" }, { tipos, produtos, noViveiro });
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.carga, { tipoId: "t45", cabe: 45, aluguelDia: 1, produtoId: "e1", produto: CAT[1], caixas: 20, quantidade: 900 });
    assert.equal(ok.mudasSugeridas, 900);
    assert.equal(validarCarga({ forma: "t45", chave: "id:e1", caixas: "20", mudas: "880" }, { tipos, produtos, noViveiro }).carga.quantidade, 880);
    assert.equal(validarCarga({ forma: "t45", chave: "id:e1", caixas: "20", mudas: "901" }, { tipos, produtos, noViveiro }).erros.mudas, "20 caixas levam no máximo 900");
    assert.equal(validarCarga({ forma: "t54", chave: "id:e1", caixas: "91" }, { tipos, produtos, noViveiro }).erros.caixas, "Só há 90 no viveiro");
    assert.equal(validarCarga({ forma: "t54", chave: "id:e1", caixas: "1" }, { tipos, produtos, noViveiro: new Map([["t54", 0]]) }).erros.caixas, "Não há caixa de 54 no viveiro");
    assert.equal(validarCarga({ forma: "granel", chave: "id:e2", mudas: "2.001" }, { tipos, produtos, noViveiro }).erros.mudas, "Faltam só 2.000");
    assert.deepEqual(validarCarga({ forma: "granel", chave: "id:e2", mudas: "500" }, { tipos, produtos, noViveiro }).carga, { tipoId: null, produtoId: "e2", produto: MN[1], quantidade: 500 });
    const vazio = validarCarga({}, { tipos, produtos, noViveiro });
    assert.deepEqual(Object.keys(vazio.erros).sort(), ["forma", "mudas", "produto"]);
    assert.equal(validarCarga({ forma: "granel", chave: "id:e1", mudas: "10" }, { tipos, produtos, noViveiro, soCaixas: true }).erros.forma, "Escolha o tamanho da caixa");
    // uma variedade só: não precisa escolher
    assert.equal(validarCarga({ forma: "granel", mudas: "10" }, { tipos, produtos: [produtos[1]], noViveiro }).ok, true);
});

test("validar devolução: o aluguel das que voltam, como fica depois e os erros", () => {
    const vendas = [santaRita()];
    const cliente = clienteSR();
    const r = validarDevolucao(
        { quantidades: { t54: "50", t45: "30" }, quebradas: { t45: "2" }, data: HOJE },
        { vendas, cliente, hoje: HOJE, id: "d1", agora: 100 });
    assert.equal(r.ok, true);
    assert.deepEqual(r.devolucao, { id: "d1", data: HOJE, itens: [{ tipoId: "t54", caixas: 50, quebradas: 0 }, { tipoId: "t45", caixas: 30, quebradas: 2 }], criadoEm: 100 });
    assert.equal(r.aluguel, 3360);
    assert.deepEqual(r.linhas.map(l => [l.saida, l.caixas, l.dias, l.valor]), [["2026-10-22", 80, 42, 3360]]);
    assert.equal(r.aluguelPorVenda.get("v9"), 3360);
    assert.equal(r.depois.comCliente, 200);
    assert.deepEqual(r.depois.maisAntiga, { data: "2026-11-05", dias: 28 });
    assert.equal(r.depois.porDia, 200);

    const erros = validarDevolucao({ quantidades: { t54: "151", t45: "3" }, quebradas: { t45: "4" }, data: "2026-12-04" }, { vendas, cliente, hoje: HOJE });
    assert.equal(erros.ok, false);
    assert.equal(erros.erros.tipos.t54, "Estão com o cliente só 150");
    assert.equal(erros.erros.quebradas.t45, "Mais do que as que voltaram");
    assert.equal(erros.erros.data, "A data não pode ser depois de hoje");
    assert.equal(validarDevolucao({ quantidades: {}, data: HOJE }, { vendas, cliente, hoje: HOJE }).erros.geral, "Informe quantas caixas voltaram");
    assert.equal(validarDevolucao({ quantidades: {}, data: HOJE }, { vendas: [], cliente, hoje: HOJE }).erros.geral, "Este cliente não está com caixas");
});

test("receber aluguel: limites e repartição da venda mais antiga para a mais nova", () => {
    assert.deepEqual(validarRecebimentoAluguel("6.440,00", 6440), { valor: 6440, quitou: true });
    assert.deepEqual(validarRecebimentoAluguel("1000", 6440), { valor: 1000, quitou: false });
    assert.match(validarRecebimentoAluguel("7000", 6440).erro, /Maior que o aluguel em aberto/);
    assert.equal(validarRecebimentoAluguel("0", 6440).erro, "Informe um valor maior que zero");
    assert.equal(validarRecebimentoAluguel("10", 0).erro, "Não há aluguel em aberto");
    const antiga = { id: "a", data: "2026-10-01", criadoEm: 1 };
    const nova = { id: "b", data: "2026-11-01", criadoEm: 2 };
    assert.deepEqual(repartirRecebimento(3000, [{ venda: nova, falta: 5000 }, { venda: antiga, falta: 2000 }]), [{ vendaId: "a", valor: 2000 }, { vendaId: "b", valor: 1000 }]);
    assert.deepEqual(repartirRecebimento(500, [{ venda: antiga, falta: 2000 }]), [{ vendaId: "a", valor: 500 }]);
});

test("mensagem para pedir as caixas e linhas do caminhão para o comprovante", () => {
    const v = santaRita();
    const sit = situacaoCaixasCliente([v], clienteSR(), HOJE);
    assert.equal(mensagemPedirCaixas(clienteSR(), sit, { viveiro: "Viveiro Boa Muda", falta: 6440 }),
        `Olá, Fazenda! Tudo bem? Estão com vocês 280 caixas do Viveiro Boa Muda, as primeiras desde 22/10. O aluguel até hoje está em ${dinheiro(6440)}. Pode mandar as caixas de volta no próximo caminhão? Obrigado!`);
    assert.equal(mensagemPedirCaixas({ nome: "" }, { comCliente: 1, maisAntiga: null }, {}),
        "Olá! Tudo bem? Estão com vocês 1 caixa do viveiro. Pode mandar as caixas de volta no próximo caminhão? Obrigado!");
    assert.deepEqual(linhasDaRetirada(v.retiradas[0], v), [
        { produto: CAT[1], comoFoi: "50 caixas de 54", quantidade: 2700, caixas: 50 },
        { produto: CAT[1], comoFoi: "30 caixas de 45", quantidade: 1350, caixas: 30 }
    ]);
    const antiga = { id: "rx", data: "2026-10-01", itens: [{ produtoId: "e1", quantidade: 100 }] };
    assert.deepEqual(linhasDaRetirada(antiga, v), [{ produto: CAT[1], comoFoi: "", quantidade: 100, caixas: 0 }]);
});

test("diárias: no mesmo dia conta 1; o resto continua igual (1 a cada dia que vira)", () => {
    const conta = (saida, volta, hoje = HOJE) => {
        const v = vendaSimples("v1", "c1", saida, "t54", 54, 100);
        const cliente = { id: "c1", devolucoes: volta ? [{ id: "d1", data: volta, criadoEm: 1, itens: [{ tipoId: "t54", caixas: 100 }] }] : [] };
        const sit = situacaoCaixasCliente([v], cliente, hoje);
        return [sit.porcoes[0].dias, sit.aluguelAteHoje];
    };
    assert.deepEqual(conta("2026-12-03", "2026-12-03"), [1, 100], "saiu hoje e voltou hoje: 1 diária");
    assert.deepEqual(conta("2026-12-02", "2026-12-03"), [1, 100], "saiu ontem e voltou hoje: 1 diária (igual)");
    assert.deepEqual(conta("2026-11-30", "2026-12-04", "2026-12-04"), [4, 400], "segunda a sexta: 4 diárias (igual)");
    assert.deepEqual(conta("2026-12-03", null), [0, 0], "saiu hoje e continua com o cliente: começa a contar amanhã");
    assert.deepEqual(conta("2026-12-02", null), [1, 100], "saiu ontem e continua: 1 diária");
    assert.deepEqual(conta("2026-12-05", "2026-12-03"), [0, 0], "data da volta antes da saída: não cobra");
});

test("o exemplo combinado: as mais velhas voltam primeiro, e as de hoje que voltam hoje pagam 1 diária", () => {
    // o cliente tinha 50 caixas desde 28/11; hoje saíram 100 e voltaram 100 no mesmo caminhão
    const antiga = vendaSimples("v1", "c1", "2026-11-28", "t54", 54, 50);
    const hoje = { ...vendaSimples("v2", "c1", HOJE, "t54", 54, 100), criadoEm: 2 };
    const cliente = { id: "c1", nome: "Fazenda Boa Vista", devolucoes: [] };
    const r = validarDevolucao({ quantidades: { t54: "100" }, data: HOJE }, { vendas: [antiga, hoje], cliente, hoje: HOJE, id: "d1", agora: 5 });
    assert.equal(r.ok, true);
    assert.deepEqual(r.linhas.map(l => [l.saida, l.volta, l.caixas, l.dias, l.valor]), [
        ["2026-11-28", HOJE, 50, 5, 250],
        [HOJE, HOJE, 50, 1, 50]
    ]);
    assert.equal(r.aluguel, 300);
    assert.equal(r.depois.comCliente, 50, "ficam as 50 mais novas");
    assert.deepEqual(r.depois.abertas.map(a => [a.data, a.caixas, a.dias]), [[HOJE, 50, 0]], "e começam a contar amanhã");
    assert.equal(r.depois.aluguelAteHoje, 300);
    assert.equal(r.depois.porDia, 50);
    // amanhã: as 50 que ficaram contam 1 diária
    const amanha = situacaoCaixasCliente([antiga, hoje], { ...cliente, devolucoes: [r.devolucao] }, "2026-12-04");
    assert.equal(amanha.aluguelAteHoje, 350);
});

// ---------- aluguel só de caixas (sem mudas) ----------

const aluguelCx = (id, data, itens, criadoEm = 1) => ({ id, data, criadoEm, itens: itens.map(([tipoId, cabe, caixas]) => ({ tipoId, cabe, aluguelDia: 1, caixas })) });

test("aluguel só de caixas: conta por dia como as outras e o recebido fica no cliente", () => {
    const cliente = { id: "c2", nome: "Sítio Boa Vista", alugueis: [aluguelCx("a1", "2026-11-30", [["t54", 54, 100]])], alugueisPagos: { a1: 100 } };
    const sit = situacaoCaixasCliente([], cliente, HOJE);
    assert.equal(sit.comCliente, 100);
    assert.equal(sit.aluguelAteHoje, 300, "100 caixas × 3 diárias");
    assert.equal(sit.porDia, 100);
    assert.deepEqual(sit.maisAntiga, { data: "2026-11-30", dias: 3 });
    const conta = contaDoAluguel(sit.alugueis[0], sit, cliente);
    assert.deepEqual([conta.aluguel, conta.pago, conta.falta, conta.comCliente], [300, 100, 200, 100]);
    assert.deepEqual(aluguelDoCliente([], cliente, sit), { aluguel: 300, pago: 100, falta: 200, porDia: 100 });
    assert.equal(pagoDoAluguel(cliente, "a1"), 100);
    assert.equal(pagoDoAluguel(cliente, "nao-existe"), 0);
    assert.equal(descricaoCaixas(sit.alugueis[0].itens), "100 caixas de 54");
    assert.equal(descricaoCaixas([{ cabe: 54, caixas: 100 }, { cabe: 45, caixas: 30 }]), "130 caixas (100 de 54 e 30 de 45)");
    // aluguéis inválidos ficam de fora
    assert.equal(alugueisDoCliente({ alugueis: [{ id: "x", data: "ontem", itens: [] }, null, aluguelCx("a2", "2026-12-01", [["t54", 54, 0]])] }).length, 0);
});

test("devolução: as mais velhas voltam primeiro, venham de venda ou de aluguel", () => {
    const venda = vendaSimples("v1", "c2", "2026-11-20", "t54", 54, 50);
    const cliente = { id: "c2", nome: "Sítio Boa Vista", alugueis: [aluguelCx("a1", "2026-11-25", [["t54", 54, 100]], 5)], devolucoes: [] };
    const r = validarDevolucao({ quantidades: { t54: "120" }, data: "2026-12-01" }, { vendas: [venda], cliente, hoje: HOJE, id: "d1", agora: 9 });
    assert.equal(r.ok, true);
    assert.deepEqual(r.linhas.map(l => [l.saida, l.caixas, l.dias, l.valor]), [["2026-11-20", 50, 11, 550], ["2026-11-25", 70, 6, 420]]);
    assert.deepEqual([...r.aluguelPorVenda], [["v1", 550]]);
    assert.deepEqual([...r.aluguelPorAluguel], [["a1", 420]]);
    assert.equal(r.depois.comCliente, 30, "ficam 30 do aluguel, as mais novas");
    const depois = { ...cliente, devolucoes: [r.devolucao] };
    const sit = situacaoCaixasCliente([venda], depois, HOJE);
    assert.equal(contaDoAluguel(depois.alugueis[0], sit, depois).aluguel, 420 + 30 * 8);
    // receber: vai primeiro para a venda (mais antiga), depois para o aluguel
    const abertas = aluguelEmAbertoDoCliente([venda], depois, sit);
    assert.deepEqual(abertas.map(x => [x.venda ? "venda" : "aluguel", x.falta]), [["venda", 550], ["aluguel", 660]]);
    assert.deepEqual(repartirRecebimento(700, abertas), [{ vendaId: "v1", valor: 550 }, { aluguelId: "a1", clienteId: "c2", valor: 150 }]);
});

test("visão geral: quem só aluga caixas entra nas caixas com clientes e no aluguel a receber", () => {
    const clientes = [{ id: "c2", nome: "Sítio Boa Vista", alugueis: [aluguelCx("a1", "2026-12-01", [["t54", 54, 100], ["t45", 45, 20]])] }];
    const e = estoqueCaixas(cfg, [], clientes, HOJE);
    assert.deepEqual(e.tipos.map(t => [t.nome, t.fora, t.noViveiro]), [["Caixa de 54", 100, 200], ["Caixa de 45", 20, 480]]);
    assert.equal(e.clientes.length, 1);
    assert.equal(e.aluguelFalta, 240, "120 caixas × 2 diárias");
    assert.equal(e.porDia, 120);
});

test("alugar caixas: conferências e o que fica gravado", () => {
    const tipos = tiposAtivos(cfg);
    const noViveiro = new Map([["t54", 130], ["t45", 350]]);
    const cliente = { id: "c2", nome: "Sítio Boa Vista" };
    const base = { tipos, noViveiro, vendas: [], hoje: HOJE, id: "a9", agora: 77 };
    let r = validarAluguelCaixas({ quantidades: {}, data: HOJE }, { ...base, cliente: null });
    assert.equal(r.ok, false);
    assert.equal(r.erros.cliente, "Escolha o cliente");
    assert.equal(r.erros.geral, "Informe quantas caixas vão");
    r = validarAluguelCaixas({ quantidades: { t54: "131", t45: "1,5" }, data: "2026-12-04" }, { ...base, cliente });
    assert.deepEqual(r.erros.tipos, { t54: "Só há 130 no viveiro", t45: "Informe um número inteiro" });
    assert.equal(r.erros.data, "A data não pode ser depois de hoje");
    r = validarAluguelCaixas({ quantidades: { t54: "100", t45: "" }, data: HOJE, obs: "  placa  ABC " }, { ...base, cliente });
    assert.equal(r.ok, true);
    assert.deepEqual(r.aluguel, { id: "a9", data: HOJE, itens: [{ tipoId: "t54", cabe: 54, aluguelDia: 1, caixas: 100 }], criadoEm: 77, obs: "placa ABC" });
    assert.deepEqual([r.caixas, r.porDia, r.antes.comCliente, r.depois.comCliente], [100, 100, 0, 100]);
    r = validarAluguelCaixas({ quantidades: { t54: "1" }, data: HOJE }, { ...base, noViveiro: new Map([["t54", 0]]), cliente });
    assert.equal(r.erros.tipos.t54, "Nenhuma no viveiro");
});

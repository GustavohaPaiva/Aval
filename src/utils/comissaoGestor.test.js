import { describe, expect, it } from 'vitest'
import { roundMoney } from './roundMoney'
import {
  FAIXAS_COMISSAO_GESTOR,
  INCIDENCIA_COMISSAO_GESTOR,
  consolidarComissaoGestor,
  margemSobreCusto,
  percentualComissaoGestor,
  podeAcessarComissaoGestor,
  totaisPedidoComissaoGestor,
  validarFaixaGestor,
} from './comissaoGestor'

function pedido(partial) {
  return {
    id: 'pedido-1',
    status: 'converted',
    ativo: true,
    dataNegociacao: '2026-03-10',
    cliente: 'Fazenda Sul',
    consultor: 'Ana',
    quitado: false,
    itens: [{ volume: 10, proposta: 100, custoSemIcms: 95 }],
    ...partial,
  }
}

describe('faixas da comissão do gestor', () => {
  const limites = [3, 4, 5, 6, 7]

  it('trata o limite exato, o valor imediatamente abaixo e o imediatamente acima', () => {
    expect(percentualComissaoGestor(2.999999999)).toBe(0)
    expect(percentualComissaoGestor(3)).toBe(0.2)
    expect(percentualComissaoGestor(3.0000001)).toBe(0.2)

    expect(percentualComissaoGestor(3.999999999)).toBe(0.2)
    expect(percentualComissaoGestor(4)).toBe(0.25)
    expect(percentualComissaoGestor(4.0000001)).toBe(0.25)

    expect(percentualComissaoGestor(4.999999999)).toBe(0.25)
    expect(percentualComissaoGestor(5)).toBe(0.3)
    expect(percentualComissaoGestor(5.0000001)).toBe(0.3)

    expect(percentualComissaoGestor(5.999999999)).toBe(0.3)
    expect(percentualComissaoGestor(6)).toBe(0.35)
    expect(percentualComissaoGestor(6.0000001)).toBe(0.35)

    expect(percentualComissaoGestor(6.999999999)).toBe(0.35)
    expect(percentualComissaoGestor(7)).toBe(0.4)
    expect(percentualComissaoGestor(7.0000001)).toBe(0.4)
    expect(limites).toHaveLength(5)
  })

  it('não arredonda 2,999 para a faixa de 3%', () => {
    expect(percentualComissaoGestor(2.999)).toBe(0)
    expect(percentualComissaoGestor(6.999)).toBe(0.35)
  })

  it('zera margem negativa, ausente ou inválida', () => {
    expect(percentualComissaoGestor(-0.01)).toBe(0)
    expect(percentualComissaoGestor(-10)).toBe(0)
    expect(percentualComissaoGestor(null)).toBe(0)
    expect(percentualComissaoGestor(Number.NaN)).toBe(0)
    expect(percentualComissaoGestor(Number.POSITIVE_INFINITY)).toBe(0)
  })
})

describe('consolidação', () => {
  it('soma vendas e custos antes da margem e não usa a média dos pedidos', () => {
    const resultado = consolidarComissaoGestor([
      pedido({
        id: 'a',
        itens: [{ volume: 2, proposta: 500, custoSemIcms: 450 }],
      }),
      pedido({
        id: 'b',
        dataNegociacao: '2026-03-11',
        itens: [{ volume: 1, proposta: 500, custoSemIcms: 480 }],
      }),
    ], { de: '2026-03-01', ate: '2026-03-31' })

    expect(resultado.totalVendas).toBe(1500)
    expect(resultado.totalCustos).toBe(1380)
    expect(resultado.lucroBruto).toBe(120)
    const margem = margemSobreCusto(1500, 1380)
    expect(resultado.margemPercentual).toBe(margem)
    const media = (
      margemSobreCusto(1000, 900) + margemSobreCusto(500, 480)
    ) / 2
    expect(resultado.margemPercentual).not.toBe(media)
    expect(resultado.comissaoPercentual).toBe(percentualComissaoGestor(margem))
    expect(resultado.incidencia).toBe(INCIDENCIA_COMISSAO_GESTOR)
    expect(resultado.comissaoValor).toBe(
      roundMoney((resultado.lucroBruto * resultado.comissaoPercentual) / 100),
    )
  })

  it('inclui pedido em aberto e pedido quitado, sem a regra do consultor', () => {
    const resultado = consolidarComissaoGestor([
      pedido({ id: 'aberto', quitado: false }),
      pedido({ id: 'quitado', quitado: true, dataNegociacao: '2026-03-12' }),
    ])
    expect(resultado.pedidos.map((row) => row.id)).toEqual(['aberto', 'quitado'])
  })

  it('deixa de fora cancelado, inativo e não convertido', () => {
    const resultado = consolidarComissaoGestor([
      pedido({ id: 'ok' }),
      pedido({ id: 'cancelado', status: 'cancelled' }),
      pedido({ id: 'inativo', ativo: false }),
      pedido({ id: 'rascunho', status: 'draft' }),
      pedido({ id: 'pendente', status: 'pending' }),
      pedido({ id: 'aprovado', status: 'approved' }),
      pedido({ id: 'conversao', status: 'conversion_requested' }),
    ])
    expect(resultado.pedidos.map((row) => row.id)).toEqual(['ok'])
  })

  it('respeita a data de negociação em America/Sao_Paulo', () => {
    const resultado = consolidarComissaoGestor([
      pedido({ id: 'dentro', dataNegociacao: '2026-03-01' }),
      pedido({
        id: 'vira-o-dia',
        dataNegociacao: null,
        createdAt: '2026-03-01T02:30:00Z',
      }),
      pedido({ id: 'antes', dataNegociacao: '2026-02-28' }),
      pedido({ id: 'sem-data', dataNegociacao: null, createdAt: null }),
    ], { de: '2026-03-01', ate: '2026-03-31' })

    expect(resultado.pedidos.map((row) => row.id)).toEqual(['dentro'])
  })

  it('prefere a data gravada e não reinterpreta o dia civil', () => {
    const resultado = consolidarComissaoGestor([
      pedido({
        id: 'gravada',
        dataNegociacao: '2026-03-15',
        createdAt: '2026-01-01T02:30:00Z',
      }),
    ], { de: '2026-03-01', ate: '2026-03-31' })
    expect(resultado.pedidos[0].dataVenda).toBe('2026-03-15')
  })

  it('período sem pedidos zera os indicadores', () => {
    const resultado = consolidarComissaoGestor([
      pedido({ dataNegociacao: '2026-01-02' }),
    ], { de: '2026-08-01', ate: '2026-08-31' })
    expect(resultado.vazio).toBe(true)
    expect(resultado.totalVendas).toBe(0)
    expect(resultado.totalCustos).toBe(0)
    expect(resultado.lucroBruto).toBe(0)
    expect(resultado.margemPercentual).toBeNull()
    expect(resultado.comissaoPercentual).toBe(0)
    expect(resultado.comissaoValor).toBe(0)
    expect(resultado.faixas.some((faixa) => faixa.atingida)).toBe(false)
  })

  it('custo zerado não gera margem infinita nem comissão', () => {
    const resultado = consolidarComissaoGestor([
      pedido({ itens: [{ volume: 4, proposta: 100, custoSemIcms: 0 }] }),
    ])
    expect(resultado.totalVendas).toBe(400)
    expect(resultado.totalCustos).toBe(0)
    expect(resultado.lucroBruto).toBe(400)
    expect(resultado.margemPercentual).toBeNull()
    expect(resultado.comissaoPercentual).toBe(0)
    expect(resultado.comissaoValor).toBe(0)
    expect(resultado.pedidos[0].margemPercentual).toBeNull()
  })

  it('margem negativa cai na faixa de 0%', () => {
    const resultado = consolidarComissaoGestor([
      pedido({ itens: [{ volume: 1, proposta: 90, custoSemIcms: 100 }] }),
    ])
    expect(resultado.lucroBruto).toBe(-10)
    expect(resultado.margemPercentual).toBeLessThan(0)
    expect(resultado.comissaoPercentual).toBe(0)
    expect(resultado.comissaoValor).toBe(0)
    expect(resultado.faixas[0].atingida).toBe(true)
  })

  it('exclui custo ausente, custo negativo e valor inválido', () => {
    expect(totaisPedidoComissaoGestor(pedido({
      itens: [{ volume: 1, proposta: 10, custoSemIcms: null }],
    }))).toBeNull()
    expect(totaisPedidoComissaoGestor(pedido({
      itens: [{ volume: 1, proposta: 10, custoSemIcms: -1 }],
    }))).toBeNull()
    expect(totaisPedidoComissaoGestor(pedido({
      itens: [{ volume: 1, proposta: Number.NaN, custoSemIcms: 1 }],
    }))).toBeNull()
    expect(totaisPedidoComissaoGestor(pedido({ itens: [] }))).toBeNull()

    const resultado = consolidarComissaoGestor([
      pedido({ id: 'valido' }),
      pedido({
        id: 'sem-custo',
        itens: [{ volume: 2, proposta: 80, custoSemIcms: null }],
      }),
    ])
    expect(resultado.pedidos.map((row) => row.id)).toEqual(['valido'])
  })

  it('não usa o custo com ICMS', () => {
    const resultado = consolidarComissaoGestor([
      pedido({
        itens: [{
          volume: 1,
          proposta: 110,
          custoSemIcms: 100,
          custo_brl_unitario: 50,
        }],
      }),
    ])
    expect(resultado.totalCustos).toBe(100)
    expect(resultado.margemPercentual).toBeCloseTo(10, 10)
    expect(resultado.comissaoPercentual).toBe(0.4)
  })

  it('restringe o acesso ao gestor', () => {
    expect(podeAcessarComissaoGestor('gestor')).toBe(true)
    expect(podeAcessarComissaoGestor('consultor')).toBe(false)
    expect(podeAcessarComissaoGestor('financeiro')).toBe(false)
    expect(podeAcessarComissaoGestor('logistica')).toBe(false)
    expect(podeAcessarComissaoGestor(null)).toBe(false)
  })

  it('marca só a faixa atingida, sem interpolar', () => {
    const resultado = consolidarComissaoGestor([
      pedido({ itens: [{ volume: 1, proposta: 105, custoSemIcms: 100 }] }),
    ])
    expect(resultado.margemPercentual).toBeCloseTo(5, 10)
    expect(resultado.comissaoPercentual).toBe(0.3)
    expect(resultado.faixas.filter((faixa) => faixa.atingida).map((faixa) => faixa.percentual))
      .toEqual([0.3])
    expect(FAIXAS_COMISSAO_GESTOR).toHaveLength(6)
  })

  it('usa a faixa editada no lugar da tabela padrão', () => {
    const faixas = [
      { minimo: null, maximo: 10, percentual: 1 },
      { minimo: 10, maximo: null, percentual: 2 },
    ]
    const resultado = consolidarComissaoGestor([
      pedido({ itens: [{ volume: 1, proposta: 105, custoSemIcms: 100 }] }),
    ], { faixas })
    expect(resultado.comissaoPercentual).toBe(1)
    expect(resultado.lucroBruto).toBe(5)
    expect(resultado.comissaoValor).toBe(0.05)
    expect(resultado.faixas.find((faixa) => faixa.atingida)?.rotulo).toBe('Abaixo de 10%')
    expect(percentualComissaoGestor(10, faixas)).toBe(2)
    expect(percentualComissaoGestor(9.999999, faixas)).toBe(1)
  })

  it('incide 0,300% sobre o lucro bruto: 100.000 de vendas e 80.000 de custos geram R$ 60', () => {
    const resultado = consolidarComissaoGestor([
      pedido({
        itens: [{ volume: 1, proposta: 100000, custoSemIcms: 80000 }],
      }),
    ], {
      faixas: [{ minimo: 7, maximo: null, percentual: 0.3 }],
    })

    expect(resultado.totalVendas).toBe(100000)
    expect(resultado.totalCustos).toBe(80000)
    expect(resultado.lucroBruto).toBe(20000)
    expect(resultado.margemPercentual).toBe(25)
    expect(resultado.comissaoPercentual).toBe(0.3)
    expect(resultado.comissaoValor).toBe(60)
    expect(resultado.incidencia).toBe('lucro')
  })

  it('não gera comissão quando o lucro bruto é negativo', () => {
    const resultado = consolidarComissaoGestor([
      pedido({ itens: [{ volume: 1, proposta: 90, custoSemIcms: 100 }] }),
    ], {
      faixas: [{ minimo: null, maximo: 3, percentual: 0.4 }],
    })

    expect(resultado.lucroBruto).toBe(-10)
    expect(resultado.comissaoPercentual).toBe(0.4)
    expect(resultado.comissaoValor).toBe(0)
  })

  it('recusa faixa que cruza outra e aceita o limite encostado', () => {
    const outras = [{ minimo: 3, maximo: 4, percentual: 0.2 }]
    expect(validarFaixaGestor({ minimo: 3.5, maximo: 5, percentual: 0.3 }, outras).ok).toBe(false)
    expect(validarFaixaGestor({ minimo: 4, maximo: 5, percentual: 0.25 }, outras).ok).toBe(true)
    expect(validarFaixaGestor({ minimo: null, maximo: null, percentual: 0.2 }, outras).ok).toBe(false)
    expect(validarFaixaGestor({ minimo: 5, maximo: 5, percentual: 0.2 }, []).ok).toBe(false)
  })
})

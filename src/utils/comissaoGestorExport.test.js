import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { consolidarComissaoGestor } from './comissaoGestor'
import { workbookComissaoGestor } from './comissaoGestorExport'

function pedido(id, venda, custo) {
  return {
    id,
    status: 'converted',
    ativo: true,
    dataNegociacao: '2026-04-02',
    cliente: `Cliente ${id}`,
    consultor: 'Bruno',
    itens: [{ volume: 1, proposta: venda, custoSemIcms: custo }],
  }
}

describe('Excel da comissão do gestor', () => {
  it('repete os mesmos números da consolidação', () => {
    const resultado = consolidarComissaoGestor([
      pedido('pedido-a', 1000, 940),
      pedido('pedido-b', 500, 470),
    ], { de: '2026-04-01', ate: '2026-04-30' })

    const book = workbookComissaoGestor(XLSX, resultado)
    expect(book.SheetNames).toEqual(['Resumo', 'Pedidos', 'Tabela de comissões'])

    const resumo = book.Sheets.Resumo
    expect(resumo.B5.v).toBe(resultado.totalVendas)
    expect(resumo.B6.v).toBe(resultado.totalCustos)
    expect(resumo.B7.v).toBe(resultado.lucroBruto)
    expect(resumo.B8.v).toBeCloseTo(resultado.margemPercentual / 100, 12)
    expect(resumo.B9.v).toBe(resultado.comissaoPercentual / 100)
    expect(resumo.B10.v).toBe(resultado.comissaoValor)
    expect(resumo.B5.z).toContain('R$')
    expect(resumo.B8.z).toBe('0.0000%')
    expect(resumo.B9.z).toBe('0.000%')
    expect(resumo['!autofilter']).toBeTruthy()

    const pedidos = book.Sheets.Pedidos
    expect(pedidos.B2.v).toBe('pedido-a')
    expect(pedidos.E2.v).toBe(1000)
    expect(pedidos.F2.v).toBe(940)
    expect(pedidos.G2.v).toBe(resultado.pedidos[0].lucro)
    expect(pedidos.H2.v).toBeCloseTo(resultado.pedidos[0].margemPercentual / 100, 12)
    expect(pedidos.A2.z).toBe('dd/mm/yyyy')
    expect(pedidos.E2.z).toContain('R$')
    expect(pedidos['!autofilter']).toBeTruthy()

    const faixas = book.Sheets['Tabela de comissões']
    const atingida = resultado.faixas.find((faixa) => faixa.atingida)
    const linha = resultado.faixas.findIndex((faixa) => faixa.atingida) + 2
    const marca = faixas[XLSX.utils.encode_cell({ r: linha - 1, c: 2 })]
    const pct = faixas[XLSX.utils.encode_cell({ r: linha - 1, c: 1 })]
    expect(marca.v).toBe('Atingida')
    expect(pct.v).toBe(atingida.percentual / 100)
    expect(pct.z).toBe('0.000%')
    expect(faixas['!autofilter']).toBeTruthy()
  })

  it('exporta a comissão sobre o lucro bruto, igual à consolidação', () => {
    const resultado = consolidarComissaoGestor([
      pedido('pedido-lucro', 100000, 80000),
    ], {
      faixas: [{ minimo: 7, maximo: null, percentual: 0.3 }],
    })
    const resumo = workbookComissaoGestor(XLSX, resultado).Sheets.Resumo

    expect(resultado.comissaoValor).toBe(60)
    expect(resumo.B7.v).toBe(20000)
    expect(resumo.B9.v).toBe(0.003)
    expect(resumo.B10.v).toBe(resultado.comissaoValor)
  })

  it('exporta período vazio com comissão zero', () => {
    const resultado = consolidarComissaoGestor([], { de: '2026-01-01', ate: '2026-01-31' })
    const book = workbookComissaoGestor(XLSX, resultado)
    const resumo = book.Sheets.Resumo
    expect(resumo.B5.v).toBe(0)
    expect(resumo.B8?.v).toBeUndefined()
    expect(resumo.B10.v).toBe(0)
    expect(book.Sheets.Pedidos['!ref']).toBe('A1:H1')
  })
})

import { excelDateFromIso } from './comissaoExport'

const DATE_FMT = 'dd/mm/yyyy'
const MONEY_FMT = '"R$"#,##0.00'
const MARGIN_FMT = '0.0000%'
const COMMISSION_FMT = '0.000%'

function periodoCell(iso) {
  return excelDateFromIso(iso)
}

function applyFormats(sheet, XLSX, columns) {
  const ref = sheet['!ref']
  if (!ref) return
  const range = XLSX.utils.decode_range(ref)
  for (let row = 1; row <= range.e.r; row += 1) {
    for (const [col, format] of columns) {
      const cell = sheet[XLSX.utils.encode_cell({ r: row, c: col })]
      if (cell && (cell.t === 'n' || cell.t === 'd')) cell.z = format
    }
  }
  sheet['!autofilter'] = { ref }
}

export function aoaResumoGestor(resultado) {
  const margem = resultado.margemPercentual
  return [
    ['Indicador', 'Valor'],
    ['Período', resultado.periodo?.rotulo ?? ''],
    ['Início', periodoCell(resultado.periodo?.de)],
    ['Fim', periodoCell(resultado.periodo?.ate)],
    ['Total de vendas', resultado.totalVendas],
    ['Total de custos', resultado.totalCustos],
    ['Lucro bruto', resultado.lucroBruto],
    ['Margem percentual consolidada', margem == null ? null : margem / 100],
    ['Percentual de comissão', resultado.comissaoPercentual / 100],
    ['Valor da comissão do gestor', resultado.comissaoValor],
  ]
}

export function aoaPedidosGestor(resultado) {
  return [
    [
      'Data da venda',
      'Identificação do pedido',
      'Cliente',
      'Consultor',
      'Valor total da venda',
      'Valor total de custo',
      'Lucro bruto',
      'Margem percentual individual',
    ],
    ...(resultado.pedidos ?? []).map((pedido) => [
      excelDateFromIso(pedido.dataVenda),
      pedido.id,
      pedido.cliente ?? '',
      pedido.consultor ?? '',
      pedido.venda,
      pedido.custo,
      pedido.lucro,
      pedido.margemPercentual == null ? null : pedido.margemPercentual / 100,
    ]),
  ]
}

export function aoaFaixasGestor(resultado) {
  return [
    ['Faixa de margem', 'Comissão', 'Faixa atingida'],
    ...(resultado.faixas ?? []).map((faixa) => [
      faixa.rotulo,
      faixa.percentual / 100,
      faixa.atingida ? 'Atingida' : '',
    ]),
  ]
}

export function workbookComissaoGestor(XLSX, resultado) {
  const book = XLSX.utils.book_new()

  const resumo = XLSX.utils.aoa_to_sheet(aoaResumoGestor(resultado), { dateNF: DATE_FMT })
  applyFormats(resumo, XLSX, [
    [1, DATE_FMT],
  ])
  for (const row of [4, 5, 6, 9]) {
    const cell = resumo[XLSX.utils.encode_cell({ r: row, c: 1 })]
    if (cell && cell.t === 'n') cell.z = MONEY_FMT
  }
  for (const row of [7, 8]) {
    const cell = resumo[XLSX.utils.encode_cell({ r: row, c: 1 })]
    if (cell && cell.t === 'n') cell.z = row === 8 ? COMMISSION_FMT : MARGIN_FMT
  }
  resumo['!cols'] = [{ wch: 36 }, { wch: 28 }]

  const pedidos = XLSX.utils.aoa_to_sheet(aoaPedidosGestor(resultado), { dateNF: DATE_FMT })
  applyFormats(pedidos, XLSX, [
    [0, DATE_FMT],
    [4, MONEY_FMT],
    [5, MONEY_FMT],
    [6, MONEY_FMT],
    [7, MARGIN_FMT],
  ])
  pedidos['!cols'] = [16, 38, 32, 28, 24, 24, 18, 32].map((wch) => ({ wch }))

  const faixas = XLSX.utils.aoa_to_sheet(aoaFaixasGestor(resultado))
  applyFormats(faixas, XLSX, [[1, COMMISSION_FMT]])
  faixas['!cols'] = [{ wch: 32 }, { wch: 16 }, { wch: 18 }]

  XLSX.utils.book_append_sheet(book, resumo, 'Resumo')
  XLSX.utils.book_append_sheet(book, pedidos, 'Pedidos')
  XLSX.utils.book_append_sheet(book, faixas, 'Tabela de comissões')
  return book
}

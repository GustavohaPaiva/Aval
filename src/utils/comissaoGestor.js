import { saoPauloDateOnly } from './autonomiaDesconto'
import { dateKey } from './financeiroSituacao'
import { roundMoney } from './roundMoney'

/**
 * Base de incidência do percentual do gestor, confirmada pelo cliente.
 * 0,200% a 0,400% incidem sobre o lucro bruto do período.
 * Lucro negativo não gera comissão. Tela e Excel usam esta mesma função.
 */
export const INCIDENCIA_COMISSAO_GESTOR = 'lucro'

export const ACESSO_COMISSAO_GESTOR_NEGADO =
  'A comissão do gestor é exclusiva do perfil gestor.'

/**
 * Limites superiores são exclusivos. A margem não é arredondada antes da faixa.
 * percentual está em pontos (0,200 = 0,200%).
 */
export const FAIXAS_COMISSAO_GESTOR = [
  { minimo: null, maximo: 3, percentual: 0, rotulo: 'Abaixo de 3%' },
  { minimo: 3, maximo: 4, percentual: 0.2, rotulo: 'De 3% até abaixo de 4%' },
  { minimo: 4, maximo: 5, percentual: 0.25, rotulo: 'De 4% até abaixo de 5%' },
  { minimo: 5, maximo: 6, percentual: 0.3, rotulo: 'De 5% até abaixo de 6%' },
  { minimo: 6, maximo: 7, percentual: 0.35, rotulo: 'De 6% até abaixo de 7%' },
  { minimo: 7, maximo: null, percentual: 0.4, rotulo: 'A partir de 7%' },
]

export function podeAcessarComissaoGestor(role) {
  return role === 'gestor'
}

export function dataVendaComissaoGestor(pedido) {
  const negociada = dateKey(pedido?.dataNegociacao ?? pedido?.data_negociacao)
  if (negociada) return negociada
  return saoPauloDateOnly(pedido?.createdAt ?? pedido?.created_at)
}

function finite(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function dentroDoPeriodo(data, de, ate) {
  if (!data) return false
  if (de && data < de) return false
  if (ate && data > ate) return false
  return true
}

/**
 * Pedido convertido e ativo, com data de negociação no período.
 * Quitação não entra. Cancelado, inativo e não convertido ficam de fora.
 */
export function pedidoElegivelComissaoGestor(pedido, { de, ate } = {}) {
  if (!pedido || pedido.status !== 'converted') return false
  if (pedido.ativo === false) return false
  return dentroDoPeriodo(dataVendaComissaoGestor(pedido), de || null, ate || null)
}

/**
 * Soma volume × valor histórico da linha. Custo é o unitário sem ICMS
 * (custo_icms_unitario), congelado no pedido. Catálogo e ICMS não entram.
 * Linha inválida tira o pedido inteiro.
 */
export function totaisPedidoComissaoGestor(pedido) {
  const itens = pedido?.itens ?? pedido?.simulation_items ?? []
  if (!itens.length) return null

  let venda = 0
  let custo = 0
  let linhas = 0

  for (const item of itens) {
    const volume = finite(item.volume)
    if (volume == null || volume < 0) return null
    if (volume === 0) continue

    const proposta = finite(item.proposta)
    const custoUnit = finite(item.custoSemIcms ?? item.custo_icms_unitario)
    if (proposta == null || proposta < 0) return null
    if (custoUnit == null || custoUnit < 0) return null

    venda += volume * proposta
    custo += volume * custoUnit
    linhas += 1
  }

  if (linhas === 0) return null
  const vendaTotal = roundMoney(venda)
  const custoTotal = roundMoney(custo)
  if (vendaTotal < 0 || custoTotal < 0) return null
  if (vendaTotal === 0 && custoTotal === 0) return null

  return {
    venda: vendaTotal,
    custo: custoTotal,
    lucro: roundMoney(vendaTotal - custoTotal),
    margemPercentual: margemSobreCusto(vendaTotal, custoTotal),
  }
}

/** ((vendas / custos) - 1) × 100. Custo zerado não vira margem infinita. */
export function margemSobreCusto(vendas, custos) {
  const venda = Number(vendas)
  const custo = Number(custos)
  if (!Number.isFinite(venda) || !Number.isFinite(custo) || custo <= 0) return null
  if (venda < 0) return null
  return ((venda / custo) - 1) * 100
}

export function rotuloFaixaGestor(faixa) {
  const numero = (value) => Number(value).toLocaleString('pt-BR', { maximumFractionDigits: 4 })
  if (faixa?.minimo == null && faixa?.maximo != null) return `Abaixo de ${numero(faixa.maximo)}%`
  if (faixa?.minimo != null && faixa?.maximo == null) return `A partir de ${numero(faixa.minimo)}%`
  if (faixa?.minimo != null && faixa?.maximo != null) {
    return `De ${numero(faixa.minimo)}% até abaixo de ${numero(faixa.maximo)}%`
  }
  return 'Qualquer margem'
}

export function ordenarFaixasGestor(faixas) {
  return [...(faixas ?? [])].sort((a, b) => {
    const inicioA = a.minimo == null ? Number.NEGATIVE_INFINITY : a.minimo
    const inicioB = b.minimo == null ? Number.NEGATIVE_INFINITY : b.minimo
    if (inicioA !== inicioB) return inicioA - inicioB
    const fimA = a.maximo == null ? Number.POSITIVE_INFINITY : a.maximo
    const fimB = b.maximo == null ? Number.POSITIVE_INFINITY : b.maximo
    return fimA - fimB
  })
}

function faixaSobrepoe(a, b) {
  const inicioA = a.minimo == null ? Number.NEGATIVE_INFINITY : a.minimo
  const fimA = a.maximo == null ? Number.POSITIVE_INFINITY : a.maximo
  const inicioB = b.minimo == null ? Number.NEGATIVE_INFINITY : b.minimo
  const fimB = b.maximo == null ? Number.POSITIVE_INFINITY : b.maximo
  return inicioA < fimB && inicioB < fimA
}

export function validarFaixaGestor(faixa, outras = []) {
  const minimo = faixa?.minimo ?? null
  const maximo = faixa?.maximo ?? null
  const percentual = Number(faixa?.percentual)
  if (faixa?.percentual == null || faixa?.percentual === '') {
    return { ok: false, error: 'Informe o percentual de comissão.' }
  }
  if (minimo == null && maximo == null) {
    return { ok: false, error: 'Informe o início ou o fim da faixa.' }
  }
  if (minimo != null && !Number.isFinite(minimo)) {
    return { ok: false, error: 'Margem inicial inválida.' }
  }
  if (maximo != null && !Number.isFinite(maximo)) {
    return { ok: false, error: 'Margem final inválida.' }
  }
  if (minimo != null && maximo != null && !(maximo > minimo)) {
    return { ok: false, error: 'A margem final precisa ser maior que a inicial.' }
  }
  if (!Number.isFinite(percentual) || percentual < 0) {
    return { ok: false, error: 'Informe o percentual de comissão.' }
  }
  if (outras.some((outra) => faixaSobrepoe({ minimo, maximo }, outra))) {
    return { ok: false, error: 'Esta faixa cruza outra já cadastrada.' }
  }
  return { ok: true }
}

export function percentualComissaoGestor(margemPercentual, faixas = FAIXAS_COMISSAO_GESTOR) {
  const margem = Number(margemPercentual)
  if (!Number.isFinite(margem)) return 0
  const faixa = (faixas ?? []).find((item) => faixaContem(item, margem))
  return faixa ? Number(faixa.percentual) : 0
}

function faixaContem(faixa, margem) {
  const acima = faixa.minimo == null || margem >= faixa.minimo
  const abaixo = faixa.maximo == null || margem < faixa.maximo
  return acima && abaixo
}

export function valorComissaoGestor({ totalVendas, lucroBruto, percentual }) {
  const pct = Number(percentual)
  if (!Number.isFinite(pct) || pct <= 0) return 0
  const base = INCIDENCIA_COMISSAO_GESTOR === 'lucro'
    ? Number(lucroBruto)
    : Number(totalVendas)
  if (!Number.isFinite(base) || base <= 0) return 0
  return roundMoney((base * pct) / 100)
}

function dataBr(iso) {
  if (!iso) return null
  const [year, month, day] = iso.split('-')
  return `${day}/${month}/${year}`
}

function rotuloPeriodo(de, ate) {
  const inicio = dataBr(de)
  const fim = dataBr(ate)
  if (!inicio && !fim) return 'Todo o período'
  if (inicio && fim) return `${inicio} a ${fim}`
  if (inicio) return `A partir de ${inicio}`
  return `Até ${fim}`
}

/**
 * Uma consolidação para a tela e para o Excel. A margem do período é a dos
 * totais, não a média das margens dos pedidos.
 */
export function consolidarComissaoGestor(pedidos, { de, ate, faixas } = {}) {
  const inicio = de || null
  const fim = ate || null
  const tabela = ordenarFaixasGestor(faixas ?? FAIXAS_COMISSAO_GESTOR)
  const considerados = []

  for (const pedido of pedidos ?? []) {
    if (!pedidoElegivelComissaoGestor(pedido, { de: inicio, ate: fim })) continue
    const totais = totaisPedidoComissaoGestor(pedido)
    if (!totais) continue
    considerados.push({
      id: String(pedido.id ?? ''),
      dataVenda: dataVendaComissaoGestor(pedido),
      cliente: pedido.cliente || pedido.clienteNome || '',
      consultor: pedido.consultor || pedido.consultorNome || '',
      venda: totais.venda,
      custo: totais.custo,
      lucro: totais.lucro,
      margemPercentual: totais.margemPercentual,
    })
  }

  considerados.sort((a, b) => {
    const data = String(a.dataVenda).localeCompare(String(b.dataVenda))
    if (data !== 0) return data
    return String(a.id).localeCompare(String(b.id))
  })

  const totalVendas = roundMoney(considerados.reduce((sum, row) => sum + row.venda, 0))
  const totalCustos = roundMoney(considerados.reduce((sum, row) => sum + row.custo, 0))
  const lucroBruto = roundMoney(totalVendas - totalCustos)
  const margemPercentual = considerados.length
    ? margemSobreCusto(totalVendas, totalCustos)
    : null
  const comissaoPercentual = percentualComissaoGestor(margemPercentual, tabela)
  const comissaoValor = valorComissaoGestor({
    totalVendas,
    lucroBruto,
    percentual: comissaoPercentual,
  })

  return {
    incidencia: INCIDENCIA_COMISSAO_GESTOR,
    periodo: { de: inicio, ate: fim, rotulo: rotuloPeriodo(inicio, fim) },
    totalVendas,
    totalCustos,
    lucroBruto,
    margemPercentual,
    comissaoPercentual,
    comissaoValor,
    pedidos: considerados,
    faixas: tabela.map((faixa) => ({
      ...faixa,
      rotulo: faixa.rotulo || rotuloFaixaGestor(faixa),
      atingida: margemPercentual != null && faixaContem(faixa, margemPercentual),
    })),
    vazio: considerados.length === 0,
  }
}

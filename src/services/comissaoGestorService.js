import { supabase } from './supabase'
import {
  ACESSO_COMISSAO_GESTOR_NEGADO,
  ordenarFaixasGestor,
  podeAcessarComissaoGestor,
  validarFaixaGestor,
} from '../utils/comissaoGestor'

const PAGE = 200

const PEDIDO_SELECT = `
  id, user_id, status, ativo, data_negociacao, created_at,
  clients(nome),
  simulation_items(volume, proposta, custo_icms_unitario)
`

function one(value) {
  return Array.isArray(value) ? value[0] : value
}

function mapPedido(row, nomes) {
  return {
    id: row.id,
    status: row.status,
    ativo: row.ativo,
    dataNegociacao: row.data_negociacao,
    createdAt: row.created_at,
    cliente: one(row.clients)?.nome || '',
    consultor: nomes.get(row.user_id) || '',
    itens: (row.simulation_items ?? []).map((item) => ({
      volume: item.volume,
      proposta: item.proposta,
      custoSemIcms: item.custo_icms_unitario,
    })),
  }
}

async function pagePedidos() {
  const rows = []
  let offset = 0
  let total = null
  do {
    const result = await supabase
      .from('simulations')
      .select(PEDIDO_SELECT, { count: 'exact' })
      .eq('status', 'converted')
      .eq('ativo', true)
      .order('id')
      .range(offset, offset + PAGE - 1)
    if (result.error) throw result.error
    total = result.count ?? total
    const page = result.data ?? []
    rows.push(...page)
    offset += page.length
    if (!page.length) break
  } while (total == null ? offset % PAGE === 0 : offset < total)
  return rows
}

async function nomesConsultores(ids) {
  const nomes = new Map()
  for (let index = 0; index < ids.length; index += 100) {
    const slice = ids.slice(index, index + 100)
    const result = await supabase.from('profiles').select('id, nome').in('id', slice)
    if (result.error) throw result.error
    for (const row of result.data ?? []) nomes.set(row.id, row.nome || '')
  }
  return nomes
}

/**
 * Pedidos convertidos e ativos. O período e a comissão ficam em
 * consolidarComissaoGestor, a mesma função da tela e do Excel.
 */
export async function fetchPedidosComissaoGestor({ role } = {}) {
  if (!podeAcessarComissaoGestor(role)) {
    return { ok: false, error: ACESSO_COMISSAO_GESTOR_NEGADO }
  }
  if (!supabase) return { ok: false, error: 'Supabase não configurado.' }

  try {
    const rows = await pagePedidos()
    const ids = [...new Set(rows.map((row) => row.user_id).filter(Boolean))]
    const nomes = await nomesConsultores(ids)
    return { ok: true, rows: rows.map((row) => mapPedido(row, nomes)) }
  } catch (error) {
    return { ok: false, error: error?.message || 'Não foi possível carregar a comissão do gestor.' }
  }
}

const FAIXA_SELECT = 'id, margem_minima, margem_maxima, comissao_percentual'

function numeroOuNulo(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function mapFaixaGestor(row) {
  return {
    id: row.id,
    minimo: numeroOuNulo(row.margem_minima),
    maximo: numeroOuNulo(row.margem_maxima),
    percentual: numeroOuNulo(row.comissao_percentual) ?? 0,
  }
}

function acessoNegado(role) {
  if (!podeAcessarComissaoGestor(role)) {
    return { ok: false, error: ACESSO_COMISSAO_GESTOR_NEGADO }
  }
  if (!supabase) return { ok: false, error: 'Supabase não configurado.' }
  return null
}

export async function fetchFaixasComissaoGestor({ role } = {}) {
  const negado = acessoNegado(role)
  if (negado) return negado
  const { data, error } = await supabase
    .from('comissao_gestor_faixas')
    .select(FAIXA_SELECT)
  if (error) return { ok: false, error: error.message }
  return { ok: true, rows: ordenarFaixasGestor((data ?? []).map(mapFaixaGestor)) }
}

async function usuarioId() {
  const { data } = await supabase.auth.getSession()
  return data.session?.user?.id ?? null
}

export async function salvarFaixaComissaoGestor({
  role,
  id,
  minimo,
  maximo,
  percentual,
  outras = [],
} = {}) {
  const negado = acessoNegado(role)
  if (negado) return negado
  const faixa = {
    minimo: numeroOuNulo(minimo),
    maximo: numeroOuNulo(maximo),
    percentual: percentual == null || percentual === '' ? null : Number(percentual),
  }
  const valida = validarFaixaGestor(faixa, outras)
  if (!valida.ok) return valida

  const payload = {
    margem_minima: faixa.minimo,
    margem_maxima: faixa.maximo,
    comissao_percentual: faixa.percentual,
    updated_by: await usuarioId(),
  }
  const query = id
    ? supabase.from('comissao_gestor_faixas').update(payload).eq('id', id)
    : supabase.from('comissao_gestor_faixas').insert(payload)
  const { data, error } = await query.select(FAIXA_SELECT).single()
  if (error) return { ok: false, error: error.message }
  return { ok: true, row: mapFaixaGestor(data) }
}

export async function removerFaixaComissaoGestor({ role, id } = {}) {
  const negado = acessoNegado(role)
  if (negado) return negado
  if (!id) return { ok: false, error: 'Faixa não encontrada.' }
  const { error } = await supabase.from('comissao_gestor_faixas').delete().eq('id', id)
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

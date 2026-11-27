import { describe, expect, it } from 'vitest'
import { ACESSO_COMISSAO_GESTOR_NEGADO } from '../utils/comissaoGestor'
import {
  fetchFaixasComissaoGestor,
  fetchPedidosComissaoGestor,
  removerFaixaComissaoGestor,
  salvarFaixaComissaoGestor,
} from './comissaoGestorService'

describe('acesso à comissão do gestor', () => {
  it('não consulta o banco para consultor, financeiro ou logística', async () => {
    for (const role of ['consultor', 'financeiro', 'logistica', null, undefined]) {
      const result = await fetchPedidosComissaoGestor({ role })
      expect(result).toEqual({ ok: false, error: ACESSO_COMISSAO_GESTOR_NEGADO })
    }
  })

  it('não grava faixa para quem não é gestor', async () => {
    const salvar = await salvarFaixaComissaoGestor({ role: 'consultor', percentual: 1, minimo: 3, maximo: 4 })
    const remover = await removerFaixaComissaoGestor({ role: 'consultor', id: 'faixa-1' })
    const lista = await fetchFaixasComissaoGestor({ role: 'consultor' })
    expect(salvar).toEqual({ ok: false, error: ACESSO_COMISSAO_GESTOR_NEGADO })
    expect(remover).toEqual({ ok: false, error: ACESSO_COMISSAO_GESTOR_NEGADO })
    expect(lista).toEqual({ ok: false, error: ACESSO_COMISSAO_GESTOR_NEGADO })
  })
})

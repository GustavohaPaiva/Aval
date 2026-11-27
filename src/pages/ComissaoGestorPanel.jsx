import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { IconClipboardList, IconDollarSign, IconPackage, IconSparkles } from "../components/icons";
import { AlertMessage } from "../components/ui/AlertMessage";
import { Button } from "../components/ui/Button";
import { DataTable } from "../components/ui/DataTable";
import { DatePicker } from "../components/ui/DatePicker";
import { Input } from "../components/ui/Input";
import { InfoStatCard } from "../components/ui/InfoStatCard";
import { MobileCardList } from "../components/ui/MobileCardList";
import { useSyncPageLoading } from "../contexts/PageLoadingContext";
import { useAbortableAsync } from "../hooks/useAbortableAsync";
import { useAuth } from "../hooks/useAuth";
import { usePersistedFilters } from "../hooks/usePersistedFilters";
import {
  fetchFaixasComissaoGestor,
  fetchPedidosComissaoGestor,
  removerFaixaComissaoGestor,
  salvarFaixaComissaoGestor,
} from "../services/comissaoGestorService";
import { consolidarComissaoGestor } from "../utils/comissaoGestor";
import { workbookComissaoGestor } from "../utils/comissaoGestorExport";
import { formatBRL, formatPercentPoints } from "../utils/money";

const EMPTY_FILTERS = { dateFrom: "", dateTo: "" };

function margemLabel(value) {
  if (value == null) return "—";
  return formatPercentPoints(value, 4);
}

function formatDia(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "—";
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

function parseDecimalBr(value) {
  const normalized = String(value ?? "").trim().replace(/\./g, "").replace(",", ".");
  if (!normalized) return null;
  const num = Number.parseFloat(normalized);
  return Number.isFinite(num) ? num : Number.NaN;
}

function formatDecimalBr(value) {
  if (value == null || value === "") return "";
  const num = Number(value);
  if (!Number.isFinite(num)) return "";
  return num.toLocaleString("pt-BR", { maximumFractionDigits: 4 });
}

function FaixaGestorEditor({ faixa, outras, atingida, role, onChanged }) {
  const [minimo, setMinimo] = useState(formatDecimalBr(faixa.minimo));
  const [maximo, setMaximo] = useState(formatDecimalBr(faixa.maximo));
  const [comissao, setComissao] = useState(formatDecimalBr(faixa.percentual));
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState(null);

  async function handleSave(event) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const result = await salvarFaixaComissaoGestor({
      role,
      id: faixa.id,
      minimo: parseDecimalBr(minimo),
      maximo: parseDecimalBr(maximo),
      percentual: parseDecimalBr(comissao),
      outras,
    });
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onChanged();
  }

  async function handleRemove() {
    setRemoving(true);
    setError(null);
    const result = await removerFaixaComissaoGestor({ role, id: faixa.id });
    setRemoving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onChanged();
  }

  return (
    <form
      onSubmit={handleSave}
      className={[
        "grid gap-3 rounded-2xl border p-3 sm:grid-cols-[1fr_1fr_1fr_auto_auto] sm:items-end",
        atingida ? "border-primary-300 bg-primary-50" : "border-slate-200/90 bg-slate-50/50",
      ].join(" ")}
    >
      <Input
        label="A partir de (%)"
        inputMode="decimal"
        placeholder="Sem piso"
        value={minimo}
        onChange={(event) => setMinimo(event.target.value)}
        disabled={saving || removing}
      />
      <Input
        label="Até abaixo de (%)"
        inputMode="decimal"
        placeholder="Sem teto"
        value={maximo}
        onChange={(event) => setMaximo(event.target.value)}
        disabled={saving || removing}
      />
      <Input
        label="Comissão (%)"
        inputMode="decimal"
        value={comissao}
        onChange={(event) => setComissao(event.target.value)}
        disabled={saving || removing}
      />
      <Button type="submit" loading={saving} disabled={removing}>
        Salvar
      </Button>
      <Button type="button" variant="secondary" loading={removing} disabled={saving} onClick={handleRemove}>
        Remover
      </Button>
      {atingida ? (
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary-700 sm:col-span-5">
          Faixa atingida neste período
        </p>
      ) : null}
      {error ? (
        <p className="text-sm font-medium text-feedback-error sm:col-span-5" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function ComissaoGestorPanel() {
  const navigate = useNavigate();
  const { role } = useAuth();
  const [pedidos, setPedidos] = useState([]);
  const [faixas, setFaixas] = useState(null);
  const [faixaErro, setFaixaErro] = useState(null);
  const [novaDe, setNovaDe] = useState("");
  const [novaAte, setNovaAte] = useState("");
  const [novaComissao, setNovaComissao] = useState("");
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [filters, , patchFilters] = usePersistedFilters(
    "filters:comissao-gestor",
    EMPTY_FILTERS,
  );

  useSyncPageLoading(loading);

  useAbortableAsync(async (_signal, isActive) => {
    setLoading(true);
    setError(null);
    const [pedidosRes, faixasRes] = await Promise.all([
      fetchPedidosComissaoGestor({ role }),
      fetchFaixasComissaoGestor({ role }),
    ]);
    if (!isActive()) return;
    setLoading(false);
    if (!pedidosRes.ok) {
      setError(pedidosRes.error);
      setPedidos([]);
    } else {
      setPedidos(pedidosRes.rows);
    }
    if (!faixasRes.ok) {
      setFaixaErro(faixasRes.error);
      setFaixas(null);
      return;
    }
    setFaixaErro(null);
    setFaixas(faixasRes.rows);
  }, [role]);

  async function recarregarFaixas() {
    const result = await fetchFaixasComissaoGestor({ role });
    if (!result.ok) {
      setFaixaErro(result.error);
      return;
    }
    setFaixaErro(null);
    setFaixas(result.rows);
  }

  async function adicionarFaixa(event) {
    event.preventDefault();
    setAdding(true);
    setFaixaErro(null);
    const result = await salvarFaixaComissaoGestor({
      role,
      minimo: parseDecimalBr(novaDe),
      maximo: parseDecimalBr(novaAte),
      percentual: parseDecimalBr(novaComissao),
      outras: faixas ?? [],
    });
    setAdding(false);
    if (!result.ok) {
      setFaixaErro(result.error);
      return;
    }
    setNovaDe("");
    setNovaAte("");
    setNovaComissao("");
    await recarregarFaixas();
  }

  const resultado = useMemo(
    () => consolidarComissaoGestor(pedidos, {
      de: filters.dateFrom,
      ate: filters.dateTo,
      faixas: faixas ?? undefined,
    }),
    [pedidos, filters.dateFrom, filters.dateTo, faixas],
  );

  const columns = useMemo(() => [
    {
      key: "data",
      header: "Data",
      align: "center",
      cell: (row) => formatDia(row.dataVenda),
    },
    {
      key: "pedido",
      header: "Pedido",
      align: "center",
      cell: (row) => (
        <span className="font-mono text-xs text-slate-700" title={row.id}>
          {row.id.slice(0, 8)}
        </span>
      ),
    },
    {
      key: "cliente",
      header: "Cliente",
      align: "center",
      cell: (row) => row.cliente || "—",
    },
    {
      key: "consultor",
      header: "Consultor",
      align: "center",
      cell: (row) => row.consultor || "—",
    },
    {
      key: "venda",
      header: "Venda",
      align: "center",
      cell: (row) => formatBRL(row.venda),
    },
    {
      key: "custo",
      header: "Custo",
      align: "center",
      cell: (row) => formatBRL(row.custo),
    },
    {
      key: "lucro",
      header: "Lucro",
      align: "center",
      cell: (row) => formatBRL(row.lucro),
    },
    {
      key: "margem",
      header: "Margem",
      align: "center",
      cell: (row) => margemLabel(row.margemPercentual),
    },
  ], []);

  async function exportXlsx() {
    setExporting(true);
    try {
      const XLSX = await import("xlsx");
      XLSX.writeFile(workbookComissaoGestor(XLSX, resultado), "comissao_gestor.xlsx");
    } finally {
      setExporting(false);
    }
  }

  function openPedido(row) {
    if (!row.id) return;
    navigate(`/pedido/${encodeURIComponent(row.id)}`);
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {error ? <AlertMessage>{error}</AlertMessage> : null}

      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm sm:rounded-3xl">
        <div className="border-b border-slate-100 bg-gradient-to-r from-primary-50/70 via-white to-emerald-50/40 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary-700">
                Período
              </p>
              <p className="mt-1 text-sm text-slate-600">
                Pedidos convertidos e ativos pela data de negociação. {resultado.periodo.rotulo}.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                loading={exporting}
                disabled={loading || Boolean(error)}
                onClick={() => void exportXlsx()}
              >
                Exportar Excel
              </Button>
              {filters.dateFrom || filters.dateTo ? (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => patchFilters({ dateFrom: "", dateTo: "" })}
                >
                  Limpar período
                </Button>
              ) : null}
            </div>
          </div>
        </div>
        <div className="grid gap-4 p-4 sm:grid-cols-2 sm:p-6">
          <DatePicker
            label="Data de"
            value={filters.dateFrom}
            onChange={(event) => patchFilters({ dateFrom: event.target.value })}
          />
          <DatePicker
            label="Data até"
            value={filters.dateTo}
            onChange={(event) => patchFilters({ dateTo: event.target.value })}
          />
        </div>
      </section>

      {loading ? (
        <p className="rounded-2xl border border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500 sm:rounded-3xl">
          Carregando a comissão do gestor…
        </p>
      ) : error ? null : (
      <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <InfoStatCard
          label="Total de vendas"
          value={formatBRL(resultado.totalVendas)}
          hint="Valor histórico dos itens"
          icon={IconDollarSign}
          accent="text-primary-700 bg-primary-50"
        />
        <InfoStatCard
          label="Total de custos"
          value={formatBRL(resultado.totalCustos)}
          hint="Custo sem ICMS, congelado no pedido"
          icon={IconPackage}
          accent="text-slate-700 bg-slate-100"
        />
        <InfoStatCard
          label="Lucro bruto"
          value={formatBRL(resultado.lucroBruto)}
          hint="Vendas menos custos"
          icon={IconClipboardList}
          accent="text-emerald-700 bg-emerald-50"
        />
        <InfoStatCard
          label="Margem consolidada"
          value={margemLabel(resultado.margemPercentual)}
          hint="Sobre o total, sem média dos pedidos"
          icon={IconSparkles}
          accent="text-amber-700 bg-amber-50"
        />
        <InfoStatCard
          label="Comissão"
          value={formatPercentPoints(resultado.comissaoPercentual, 3)}
          hint="Faixa da margem consolidada"
          icon={IconSparkles}
          accent="text-primary-700 bg-primary-50"
        />
        <InfoStatCard
          label="Comissão do gestor"
          value={formatBRL(resultado.comissaoValor)}
          hint="Sobre o lucro bruto do período"
          icon={IconDollarSign}
          accent="text-white bg-primary-600"
          className="border-primary-300 bg-primary-50 p-3.5 sm:p-4"
          valueClassName="finance-text truncate text-xl font-semibold leading-tight tracking-tight text-primary-800 sm:text-2xl"
        />
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm sm:rounded-3xl">
        <div className="border-b border-slate-100 px-4 py-3.5 sm:px-6">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary-700">
            Pedidos do cálculo
          </p>
        </div>
        <div className="p-4 sm:p-6">
              <DataTable
                columns={columns}
                rows={resultado.pedidos}
                loading={loading}
                emptyMessage="Nenhum pedido convertido e ativo neste período."
                getRowKey={(row) => row.id}
                onRowClick={openPedido}
              />
              <MobileCardList
                items={resultado.pedidos}
                loading={loading}
                emptyMessage="Nenhum pedido convertido e ativo neste período."
                renderItem={(row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() => openPedido(row)}
                      className="w-full rounded-2xl border border-slate-200/90 bg-white p-4 text-center shadow-sm"
                    >
                      <p className="font-semibold text-slate-900">{row.cliente || "Cliente"}</p>
                      <p className="mt-0.5 text-sm text-slate-500">{row.consultor || "—"}</p>
                      <p className="mt-2 text-sm text-slate-500">{formatDia(row.dataVenda)}</p>
                      <p className="finance-text mt-2 text-base font-semibold text-primary-700">
                        {formatBRL(row.venda)}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Custo {formatBRL(row.custo)} · Margem {margemLabel(row.margemPercentual)}
                      </p>
                    </button>
                  </li>
                )}
              />
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm sm:rounded-3xl">
        <div className="border-b border-slate-100 px-4 py-3.5 sm:px-6">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary-700">
            Faixas de comissão
          </p>
        </div>
        <div className="space-y-3 p-4 sm:p-6">
          <p className="text-sm text-slate-600">
            O fim da faixa não entra nela. A margem não é arredondada antes de escolher a faixa.
          </p>
          {faixaErro ? <AlertMessage>{faixaErro}</AlertMessage> : null}
          {faixas
            ? faixas.map((faixa) => (
              <FaixaGestorEditor
                key={faixa.id}
                faixa={faixa}
                outras={faixas.filter((item) => item.id !== faixa.id)}
                atingida={resultado.faixas.some((item) => (
                  item.atingida && item.minimo === faixa.minimo && item.maximo === faixa.maximo
                ))}
                role={role}
                onChanged={() => void recarregarFaixas()}
              />
            ))
            : resultado.faixas.map((faixa) => (
              <div
                key={faixa.rotulo}
                className={[
                  "flex items-center justify-between rounded-2xl border px-3 py-2.5 text-sm",
                  faixa.atingida ? "border-primary-300 bg-primary-50 text-primary-900" : "border-slate-200 text-slate-700",
                ].join(" ")}
              >
                <span className="font-medium">
                  {faixa.rotulo}
                  {faixa.atingida ? " · Atingida" : ""}
                </span>
                <span className="font-semibold">{formatPercentPoints(faixa.percentual, 3)}</span>
              </div>
            ))}
          <form
            onSubmit={adicionarFaixa}
            className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-end"
          >
            <Input
              label="Nova faixa a partir de (%)"
              inputMode="decimal"
              placeholder="Sem piso"
              value={novaDe}
              onChange={(event) => setNovaDe(event.target.value)}
              disabled={adding || !faixas}
            />
            <Input
              label="Até abaixo de (%)"
              inputMode="decimal"
              placeholder="Sem teto"
              value={novaAte}
              onChange={(event) => setNovaAte(event.target.value)}
              disabled={adding || !faixas}
            />
            <Input
              label="Comissão (%)"
              inputMode="decimal"
              value={novaComissao}
              onChange={(event) => setNovaComissao(event.target.value)}
              disabled={adding || !faixas}
            />
            <Button type="submit" loading={adding} disabled={!faixas}>
              Adicionar faixa
            </Button>
          </form>
        </div>
      </section>
      </>
      )}
    </div>
  );
}

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LoadingState } from "@/components/LoadingState";
import { plansApi } from "@/lib/api";

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, "0")}` };
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-bold tabular-nums">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

/** Relatório do clube de assinatura (ADR 0006): assinantes, receita recorrente, inadimplência e uso da cota. */
export function PlanReportPanel() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const { from, to } = useMemo(() => monthRange(month), [month]);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["plan-report", from, to],
    queryFn: () => plansApi.report(from, to),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="plan-report-month" className="text-sm text-muted-foreground">
          Mês
        </label>
        <Input
          id="plan-report-month"
          type="month"
          className="h-9 w-40"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
      </div>

      {isLoading && <LoadingState />}
      {isError && <p className="text-sm text-destructive">Não foi possível carregar o relatório.</p>}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Assinantes ativos"
              value={String(data.subscribers.active)}
              hint={`+${data.subscribers.new_in_period} novos · ${data.subscribers.cancelled_in_period} cancelados no mês`}
            />
            <Stat
              label="Receita recorrente / mês"
              value={brl(data.monthly_recurring_revenue)}
              hint="Planos trimestrais e anuais divididos por mês"
            />
            <Stat
              label="Cobranças em aberto"
              value={brl(data.charges.open_amount)}
              hint={`${data.charges.open_count} cobrança${data.charges.open_count !== 1 ? "s" : ""}`}
            />
            <Stat
              label="Vencidas (benefício suspenso)"
              value={brl(data.charges.overdue_amount)}
              hint={`${data.charges.overdue_count} em aberto há ${data.charges.overdue_after_days} dias ou mais`}
            />
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Uso por plano no mês</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {data.plans.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum plano cadastrado.</p>
              ) : (
                <table className="w-full min-w-[520px] text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1.5 font-medium">Plano</th>
                      <th className="py-1.5 text-right font-medium">Assinantes</th>
                      <th className="py-1.5 text-right font-medium">Atendimentos cobertos</th>
                      <th className="py-1.5 text-right font-medium">Média por assinante</th>
                      <th className="py-1.5 text-right font-medium">Valor de tabela</th>
                      <th className="py-1.5 text-right font-medium">Comissão</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {data.plans.map((p) => (
                      <tr key={p.plan_id}>
                        <td className="py-2">{p.plan_name}</td>
                        <td className="py-2 text-right tabular-nums">{p.active_subscribers}</td>
                        <td className="py-2 text-right tabular-nums">{p.covered_services}</td>
                        <td className="py-2 text-right tabular-nums">{p.avg_covered_per_subscriber.toLocaleString("pt-BR")}</td>
                        <td className="py-2 text-right tabular-nums">{brl(p.covered_list_value)}</td>
                        <td className="py-2 text-right tabular-nums">{brl(p.covered_commission)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="mt-2 text-xs text-muted-foreground">
                Comissão dos atendimentos cobertos: percentual do barbeiro sobre o preço de tabela.
              </p>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

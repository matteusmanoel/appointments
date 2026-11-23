import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { plansApi, servicesApi, type BarbershopPlan } from "@/lib/api";

const itemSchema = z.object({
  service_id: z.string().uuid(),
  quantity_per_cycle: z.number().int().positive().nullable(),
});

const planSchema = z.object({
  name: z.string().min(1, "Nome é obrigatório").max(120),
  description: z.string().max(500).optional(),
  items: z.array(itemSchema).default([]),
  price: z.coerce.number().nonnegative("Preço deve ser ≥ 0"),
  billing_cycle: z.enum(["monthly", "quarterly", "yearly"]).default("monthly"),
});

type PlanFormValues = z.infer<typeof planSchema>;
type PlanItemValue = z.infer<typeof itemSchema>;

const CYCLE_OPTIONS = [
  { value: "monthly", label: "Mensal" },
  { value: "quarterly", label: "Trimestral" },
  { value: "yearly", label: "Anual" },
];

const EMPTY: PlanFormValues = { name: "", description: "", items: [], price: 0, billing_cycle: "monthly" };

interface PlanFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan?: BarbershopPlan | null;
  onSave: () => void;
}

export function PlanFormModal({ open, onOpenChange, plan, onSave }: PlanFormModalProps) {
  const isEditing = Boolean(plan);
  const form = useForm<PlanFormValues>({
    resolver: zodResolver(planSchema),
    defaultValues: EMPTY,
  });

  const { data: services = [] } = useQuery({
    queryKey: ["services"],
    queryFn: () => servicesApi.list(),
    enabled: open,
    select: (data) => data.filter((s) => s.is_active),
  });

  useEffect(() => {
    if (!open) return;
    if (plan) {
      form.reset({
        name: plan.name,
        description: plan.description ?? "",
        items: (plan.items ?? []).map((i) => ({ service_id: i.service_id, quantity_per_cycle: i.quantity_per_cycle })),
        price: Number(plan.price),
        billing_cycle: plan.billing_cycle,
      });
    } else {
      form.reset(EMPTY);
    }
  }, [open, plan, form]);

  const onSubmit = async (values: PlanFormValues) => {
    try {
      const body = {
        name: values.name,
        description: values.description,
        // Sem strictNullChecks no app, o zod infere campos opcionais; o schema garante os dois.
        items: values.items as Array<{ service_id: string; quantity_per_cycle: number | null }>,
        price: values.price,
        billing_cycle: values.billing_cycle,
      };
      if (isEditing && plan) await plansApi.update(plan.id, body);
      else await plansApi.create(body);
      onSave();
      onOpenChange(false);
    } catch (e) {
      console.error("[PlanFormModal] save error:", e);
    }
  };

  const items = form.watch("items") ?? [];
  const itemFor = (serviceId: string) => items.find((i) => i.service_id === serviceId);
  const setItems = (next: PlanItemValue[]) => form.setValue("items", next, { shouldDirty: true });

  const toggleService = (serviceId: string, checked: boolean) => {
    if (checked) setItems([...items, { service_id: serviceId, quantity_per_cycle: 1 }]);
    else setItems(items.filter((i) => i.service_id !== serviceId));
  };
  const setQuantity = (serviceId: string, quantity: number | null) =>
    setItems(items.map((i) => (i.service_id === serviceId ? { ...i, quantity_per_cycle: quantity } : i)));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Editar plano" : "Novo plano"}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Nome do plano</FormLabel>
                  <FormControl>
                    <Input placeholder="Ex: Plano Mensal Barba" {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Descrição (opcional)</FormLabel>
                  <FormControl>
                    <Textarea placeholder="Descreva os benefícios do plano..." rows={2} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="price"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Preço (R$)</FormLabel>
                    <FormControl>
                      <Input type="number" min="0" step="0.01" placeholder="89,90" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="billing_cycle"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Ciclo</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {CYCLE_OPTIONS.map((o) => (
                          <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="space-y-2">
              <div>
                <p className="text-sm font-medium">Serviços incluídos</p>
                <p className="text-xs text-muted-foreground">
                  Marque o serviço e diga quantas vezes por ciclo o plano cobre. Atendimento coberto sai a R$ 0,00 para o
                  cliente; a comissão do barbeiro segue sobre o preço de tabela.
                </p>
              </div>
              {services.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhum serviço ativo encontrado.</p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {services.map((s) => {
                    const item = itemFor(s.id);
                    const checkboxId = `plan-item-${s.id}`;
                    return (
                      <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
                        <Checkbox
                          id={checkboxId}
                          checked={Boolean(item)}
                          onCheckedChange={(v) => toggleService(s.id, v === true)}
                        />
                        <label htmlFor={checkboxId} className="min-w-0 flex-1 text-sm">
                          {s.name}
                        </label>
                        {item && (
                          <div className="flex items-center gap-2">
                            <Input
                              aria-label={`Quantidade de ${s.name} por ciclo`}
                              type="number"
                              min={1}
                              className="h-8 w-16"
                              disabled={item.quantity_per_cycle == null}
                              value={item.quantity_per_cycle ?? ""}
                              onChange={(e) => {
                                const n = Math.floor(Number(e.target.value));
                                setQuantity(s.id, Number.isFinite(n) && n > 0 ? n : 1);
                              }}
                            />
                            <span className="text-xs text-muted-foreground">por ciclo</span>
                            <label className="flex items-center gap-1.5 text-xs">
                              <Checkbox
                                checked={item.quantity_per_cycle == null}
                                onCheckedChange={(v) => setQuantity(s.id, v === true ? null : 1)}
                              />
                              Ilimitado
                            </label>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={form.formState.isSubmitting}>
                {form.formState.isSubmitting ? "Salvando..." : isEditing ? "Salvar" : "Criar plano"}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}

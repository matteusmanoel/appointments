import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import {
  EntityFormDialog,
  StepChoiceCard,
  StepFlowDialog,
  type StepFlowStep,
  type StepReviewItem,
} from "@/components/shared";
import { useIsMobile } from "@/hooks/use-mobile";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { plansApi, servicesApi, type BarbershopPlan } from "@/lib/api";

const planSchema = z.object({
  name: z.string().min(1, "Nome é obrigatório").max(120),
  description: z.string().max(500).optional(),
  service_ids: z.array(z.string().uuid()).optional().default([]),
  price: z.coerce.number().nonnegative("Preço deve ser ≥ 0"),
  billing_cycle: z.enum(["monthly", "quarterly", "yearly"]).default("monthly"),
  max_visits: z.coerce.number().int().positive().nullable().optional(),
});

type PlanFormValues = z.infer<typeof planSchema>;

const CYCLE_OPTIONS = [
  { value: "monthly", label: "Mensal" },
  { value: "quarterly", label: "Trimestral" },
  { value: "yearly", label: "Anual" },
];

interface PlanFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan?: BarbershopPlan | null;
  onSave: () => void;
}

export function PlanFormModal({ open, onOpenChange, plan, onSave }: PlanFormModalProps) {
  const isEditing = Boolean(plan);
  const isMobile = useIsMobile();
  const form = useForm<PlanFormValues>({
    resolver: zodResolver(planSchema),
    defaultValues: {
      name: "",
      description: "",
      service_ids: [],
      price: 0,
      billing_cycle: "monthly",
      max_visits: null,
    },
  });

  const { data: services = [] } = useQuery({
    queryKey: ["services"],
    queryFn: () => servicesApi.list(),
    enabled: open,
    select: (data) => data.filter((s) => s.is_active),
  });

  useEffect(() => {
    if (open && plan) {
      form.reset({
        name: plan.name,
        description: plan.description ?? "",
        service_ids: plan.service_ids ?? [],
        price: Number(plan.price),
        billing_cycle: plan.billing_cycle,
        max_visits: plan.max_visits,
      });
    } else if (open && !plan) {
      form.reset({
        name: "",
        description: "",
        service_ids: [],
        price: 0,
        billing_cycle: "monthly",
        max_visits: null,
      });
    }
  }, [open, plan, form]);

  const onSubmit = async (values: PlanFormValues) => {
    try {
      if (isEditing && plan) {
        await plansApi.update(plan.id, {
          name: values.name,
          description: values.description,
          service_ids: values.service_ids,
          price: values.price,
          billing_cycle: values.billing_cycle,
          max_visits: values.max_visits,
        });
      } else {
        await plansApi.create({
          name: values.name,
          description: values.description,
          service_ids: values.service_ids,
          price: values.price,
          billing_cycle: values.billing_cycle,
          max_visits: values.max_visits,
        });
      }
      onSave();
      onOpenChange(false);
    } catch (e) {
      console.error("[PlanFormModal] save error:", e);
    }
  };

  const FORM_ID = "plan-form";

  const nameField = (labelCls?: string) => (
    <FormField
      control={form.control}
      name="name"
      render={({ field }) => (
        <FormItem>
          <FormLabel className={labelCls}>Nome do plano</FormLabel>
          <FormControl>
            <Input placeholder="Ex: Plano Mensal Barba" className={labelCls ? "h-12 text-base" : undefined} autoFocus={!!labelCls} {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
  const descriptionField = (labelCls?: string) => (
    <FormField
      control={form.control}
      name="description"
      render={({ field }) => (
        <FormItem>
          <FormLabel className={labelCls}>Descrição (opcional)</FormLabel>
          <FormControl>
            <Textarea placeholder="Descreva os benefícios do plano..." rows={labelCls ? 3 : 2} autoFocus={!!labelCls} {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
  const priceField = (labelCls?: string) => (
    <FormField
      control={form.control}
      name="price"
      render={({ field }) => (
        <FormItem>
          <FormLabel className={labelCls}>Preço (R$)</FormLabel>
          <FormControl>
            <Input type="number" inputMode="decimal" min="0" step="0.01" placeholder="89,90" className={labelCls ? "h-12 text-base" : undefined} autoFocus={!!labelCls} {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
  const cycleField = (labelCls?: string) => (
    <FormField
      control={form.control}
      name="billing_cycle"
      render={({ field }) => (
        <FormItem>
          <FormLabel className={labelCls}>Ciclo</FormLabel>
          <Select onValueChange={field.onChange} value={field.value ?? ""}>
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
  );
  const maxVisitsField = (labelCls?: string) => (
    <FormField
      control={form.control}
      name="max_visits"
      render={({ field }) => (
        <FormItem>
          <FormLabel className={labelCls}>Máx. visitas por ciclo (vazio = ilimitado)</FormLabel>
          <FormControl>
            <Input
              type="number"
              inputMode="numeric"
              min="1"
              placeholder="Ex: 4"
              className={labelCls ? "h-12 text-base" : undefined}
              autoFocus={!!labelCls}
              value={field.value ?? ""}
              onChange={(e) => field.onChange(e.target.value ? Number(e.target.value) : null)}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
  const servicesField = (labelCls?: string) => (
    <FormField
      control={form.control}
      name="service_ids"
      render={({ field }) => (
        <FormItem>
          <FormLabel className={labelCls}>Serviços incluídos</FormLabel>
          <div className="mt-1 flex flex-wrap gap-2">
            {services.map((s) => {
              const selected = (field.value ?? []).includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => toggleService(s.id)}
                  aria-pressed={selected}
                  className={cn(
                    "min-h-9 rounded-full border px-3 py-1 text-xs transition-colors",
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border hover:bg-muted"
                  )}
                >
                  {s.name}
                </button>
              );
            })}
            {services.length === 0 && (
              <p className="text-xs text-muted-foreground">Nenhum serviço ativo encontrado.</p>
            )}
          </div>
          <FormMessage />
        </FormItem>
      )}
    />
  );

  const validateFields = async (fields: (keyof PlanFormValues)[], message: string) => {
    const ok = await form.trigger(fields);
    if (ok) return null;
    for (const f of fields) {
      const msg = form.formState.errors[f]?.message;
      if (typeof msg === "string" && msg) return msg;
    }
    return message;
  };

  const toggleService = (id: string) => {
    const current = form.getValues("service_ids") ?? [];
    form.setValue(
      "service_ids",
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id]
    );
  };

  const values = form.watch();
  const selectedServices = services.filter((s) => (values.service_ids ?? []).includes(s.id));
  const SR = "sr-only";

  /** Etapas compartilhadas: criação (passo a passo) e edição no mobile (lápis do "Confere?"). */
  const planSteps: StepFlowStep[] = [
    {
      id: "nome",
      question: "Qual o nome do plano?",
      incentive: "Como seus clientes vão chamar esse plano?",
      content: nameField(SR),
      validate: () => validateFields(["name"], "Informe o nome do plano."),
    },
    {
      id: "descricao",
      question: "Quer descrever o plano?",
      incentive: "Opcional. Conte os benefícios em poucas palavras.",
      optional: true,
      content: descriptionField(SR),
      validate: () => validateFields(["description"], "Confira a descrição."),
    },
    {
      id: "preco",
      question: "Quanto custa?",
      incentive: "Valor cobrado a cada ciclo.",
      content: priceField(SR),
      validate: () => validateFields(["price"], "Confira o preço do plano."),
    },
    {
      id: "ciclo",
      question: "Qual a periodicidade?",
      incentive: "De quanto em quanto tempo o plano é cobrado.",
      content: (
        <div role="radiogroup" aria-label="Ciclo" className="space-y-2">
          {CYCLE_OPTIONS.map((o) => (
            <StepChoiceCard
              key={o.value}
              selected={values.billing_cycle === o.value}
              onSelect={() =>
                form.setValue("billing_cycle", o.value as PlanFormValues["billing_cycle"], { shouldDirty: true })
              }
              title={o.label}
            />
          ))}
        </div>
      ),
      validate: () => validateFields(["billing_cycle"], "Escolha a periodicidade."),
    },
    {
      id: "visitas",
      question: "Quantas visitas por ciclo?",
      incentive: "Opcional. Deixe vazio para visitas ilimitadas.",
      optional: true,
      content: maxVisitsField(SR),
      onSkip: () => form.setValue("max_visits", null, { shouldDirty: true }),
      validate: () => validateFields(["max_visits"], "Confira o limite de visitas."),
    },
    {
      id: "servicos",
      question: "Quais serviços estão incluídos?",
      incentive: "Escolha o que o plano cobre.",
      optional: true,
      content: servicesField(SR),
    },
  ];

  const reviewItems: StepReviewItem[] = [
    { label: "Nome", value: values.name, stepId: "nome" },
    { label: "Descrição", value: values.description, stepId: "descricao" },
    {
      label: "Preço",
      value: `R$ ${Number(values.price || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      stepId: "preco",
    },
    {
      label: "Periodicidade",
      value: CYCLE_OPTIONS.find((o) => o.value === values.billing_cycle)?.label ?? "",
      stepId: "ciclo",
    },
    { label: "Máx. visitas", value: values.max_visits ? String(values.max_visits) : "Ilimitado", stepId: "visitas" },
    { label: "Serviços", value: selectedServices.map((s) => s.name).join(", ") || "Nenhum", stepId: "servicos" },
  ];

  return (
    <>
      {/* Desktop: edição no formulário completo. */}
      <EntityFormDialog
        open={open && isEditing && !isMobile}
        onOpenChange={onOpenChange}
        title="Editar plano"
        description="Defina nome, preço e regras do plano de assinatura."
        footer={
          <>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" form={FORM_ID} disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? "Salvando..." : "Salvar"}
            </Button>
          </>
        }
      >
        <Form {...form}>
          <form id={FORM_ID} onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            {nameField()}
            {descriptionField()}
            <div className="grid grid-cols-2 gap-3">
              {priceField()}
              {cycleField()}
            </div>
            {maxVisitsField()}
            {servicesField()}
          </form>
        </Form>
      </EntityFormDialog>

      {/* Criação (todas as telas) e edição no mobile ("Confere?" com lápis por campo). */}
      <Form {...form}>
        <StepFlowDialog
          open={open && (!isEditing || isMobile)}
          onOpenChange={onOpenChange}
          mode={isEditing ? "edit" : "create"}
          title={isEditing ? "Editar plano" : "Novo plano"}
          submitLabel={isEditing ? "Salvar" : "Criar plano"}
          submitting={form.formState.isSubmitting}
          onSubmit={() => form.handleSubmit(onSubmit)()}
          steps={planSteps}
          reviewItems={reviewItems}
        />
      </Form>
    </>
  );
}

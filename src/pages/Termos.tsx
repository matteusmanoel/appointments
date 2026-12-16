import { Link } from "react-router-dom";
import { LegalDocument } from "@/components/LegalDocument";
import { BILLING_PLANS } from "@/lib/billing-plans";
import {
  CANCELLATION_PATH,
  PRIVACY_PATH,
  SUPPORT_EMAIL,
  SUPPORT_HOURS_LABEL,
  SUPPORT_WHATSAPP_DISPLAY,
  SUPPLIER_ADDRESS,
  SUPPLIER_CNPJ,
  SUPPLIER_LEGAL_FORM,
  SUPPLIER_LEGAL_NAME,
  SUPPLIER_SIZE,
  TERMS_PATH,
} from "@/lib/support-contact";
import { WHATSAPP_RISK_NOTICE_TEXT } from "@/lib/whatsapp-risk-notice";

const planLine = (id: "essential" | "pro" | "premium", detail: string) => {
  const plan = BILLING_PLANS.find((item) => item.id === id);
  return `${plan?.label ?? id} — ${plan?.price ?? ""}. ${detail}`;
};

export default function Termos() {
  return (
    <LegalDocument title="Termos de Uso" path={TERMS_PATH}>
      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">1. Quem oferece o NavalhIA</h2>
        <p>
          O NavalhIA é oferecido por {SUPPLIER_LEGAL_NAME}, {SUPPLIER_LEGAL_FORM}, porte {SUPPLIER_SIZE}, CNPJ{" "}
          {SUPPLIER_CNPJ}, com endereço em {SUPPLIER_ADDRESS}. E-mail: {SUPPORT_EMAIL}. Suporte humano no WhatsApp{" "}
          {SUPPORT_WHATSAPP_DISPLAY}, {SUPPORT_HOURS_LABEL}.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">2. O que é o serviço</h2>
        <p>
          O NavalhIA é um software de assinatura para barbearias. O painel guarda serviços, profissionais, horários e
          a agenda. O link público deixa o cliente da barbearia marcar horário. Nos planos que incluem WhatsApp, um
          atendente automático responde no número que a barbearia conecta, marca, remarca e cancela horários e envia
          lembretes. Esse atendente da barbearia funciona 24 horas. O suporte humano da NavalhIA não: ele atende no
          horário acima.
        </p>
        <p>
          As respostas no WhatsApp são redigidas com apoio de inteligência artificial. O que pode ser feito — agendar,
          remarcar, cancelar, informar um horário — segue as regras do sistema e os dados cadastrados pela barbearia. O
          modelo não decide sozinho um fato que o sistema não confirmou.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">3. Planos e preço</h2>
        <p>A contratação é uma assinatura mensal recorrente, em reais, processada pelo Stripe. Os planos publicados no site são:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            {planLine(
              "essential",
              "Painel, link de agendamento e agenda online. Barbeiros sem limite de cadastro. Este plano não inclui o atendente de WhatsApp.",
            )}
          </li>
          <li>
            {planLine(
              "pro",
              "Inclui o atendente de WhatsApp 24h, lembretes 24h e 2h antes, 1 número e 3.000 respostas de IA por mês.",
            )}
          </li>
          <li>
            {planLine(
              "premium",
              "Inclui tom personalizado, várias unidades, prioridade no suporte dentro do mesmo horário, 1 número por unidade e 6.000 respostas de IA por mês.",
            )}
          </li>
        </ul>
        <p>
          Cada unidade aceita uma conexão de WhatsApp. Não há número extra à venda. Lembretes enviados pelo atendente
          entram na conta de respostas do mês. Não há prazo mínimo de permanência nem multa de fidelidade. O preço
          cobrado é o exibido no checkout no momento do pagamento. Impostos, quando devidos, seguem a legislação.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">4. Como a conta nasce</h2>
        <p>
          A compra é feita no site. Antes de pagar, é preciso aceitar estes termos e o aviso de risco do WhatsApp
          abaixo. O Stripe confirma o pagamento e a NavalhIA cria o acesso com o e-mail informado no checkout. A
          entrada no painel não depende de o e-mail chegar: o retorno do pagamento abre o primeiro acesso. A senha
          temporária, quando enviada, deve ser trocada.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">5. Aviso de risco do WhatsApp</h2>
        <p>O checkout registra este aceite, com a versão do texto, junto da contratação:</p>
        <blockquote className="border-l-2 border-white/20 pl-4 text-sm text-muted-foreground">
          {WHATSAPP_RISK_NOTICE_TEXT}
        </blockquote>
        <p>
          A NavalhIA não é o WhatsApp e não tem integração oficial com a Meta. A barbearia conecta um número, de
          preferência exclusivo, e as mensagens trafegam pela sessão desse número. Restrição, bloqueio ou mudança de
          regra da plataforma do WhatsApp podem interromper o atendente sem que a NavalhIA consiga impedir. O painel e
          o link de agendamento não dependem dessa sessão.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">6. O que a barbearia cuida</h2>
        <p>
          A barbearia é responsável pelos dados dos próprios clientes (nome, telefone e o que eles escrevem no
          WhatsApp), por ter base legal para tratá-los e por manter serviços, preços e horários corretos. A NavalhIA
          trata esses dados para executar o serviço contratado. Mensagens promocionais podem ser interrompidas quando o
          cliente da barbearia pede para parar, com uma mensagem inteira de recusa (por exemplo «PARAR»). Lembretes de
          horário marcado não são essa mensagem promocional.
        </p>
        <p>
          A prioridade de suporte do plano Premium vale dentro do horário de atendimento humano. Não há prazo máximo
          de resposta prometido além desse horário.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">7. Pagamento, falha e cancelamento</h2>
        <p>
          A cobrança recorrente é do Stripe. Se uma cobrança falhar, o e-mail de aviso informa até quando regularizar.
          Depois desse prazo, o atendimento automático (IA e lembretes) pode ser pausado até o pagamento voltar.
        </p>
        <p>
          Cancelamento, arrependimento de 7 dias e reembolso estão na{" "}
          <Link to={CANCELLATION_PATH} className="underline underline-offset-4">
            Política de Cancelamento e Reembolso
          </Link>
          . O tratamento de dados está na{" "}
          <Link to={PRIVACY_PATH} className="underline underline-offset-4">
            Política de Privacidade
          </Link>
          .
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">8. Alterações destes termos</h2>
        <p>
          A data de vigência no topo é a desta versão. Mudança de preço ou de característica essencial do plano vale
          para o ciclo seguinte e é informada antes da cobrança seguinte, pelo e-mail da conta ou no site. O uso depois
          dessa cobrança confirma a nova condição. O foro e a lei aplicável não dependem dessa atualização.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">9. Lei e foro</h2>
        <p>
          Aplica-se a lei brasileira, inclusive o Código de Defesa do Consumidor quando a contratação for de consumo.
          O foro é o do domicílio do consumidor, como prevê o Código de Defesa do Consumidor. Não há eleição de outra
          comarca.
        </p>
      </section>
    </LegalDocument>
  );
}

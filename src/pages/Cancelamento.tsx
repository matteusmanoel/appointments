import { LegalDocument } from "@/components/LegalDocument";
import { SupportContactLink } from "@/components/SupportContact";
import {
  CANCELLATION_PATH,
  SUPPORT_EMAIL,
  SUPPORT_HOURS_LABEL,
  SUPPLIER_CNPJ,
  SUPPLIER_LEGAL_NAME,
} from "@/lib/support-contact";

export default function Cancelamento() {
  return (
    <LegalDocument title="Política de Cancelamento e Reembolso" path={CANCELLATION_PATH}>
      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">1. Quem recebe o pedido</h2>
        <p>
          {SUPPLIER_LEGAL_NAME}, CNPJ {SUPPLIER_CNPJ}. Peça pelo <SupportContactLink /> ({SUPPORT_HOURS_LABEL}) ou pelo
          e-mail {SUPPORT_EMAIL}.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">2. Direito de arrependimento de 7 dias</h2>
        <p>
          Na compra feita pela internet, você pode desistir em até 7 dias corridos, contados da contratação, sem
          precisar justificar (Código de Defesa do Consumidor, art. 49). Devolvemos o valor pago nessa contratação, pelo
          mesmo meio, via Stripe.
        </p>
        <p>
          O pedido é feito pelo WhatsApp ou pelo e-mail acima. Não há um botão automático de estorno no painel: o
          estorno é lançado no Stripe depois do pedido. Este é o mínimo legal. Não prometemos devolução maior do que
          essa.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">3. Cancelar a renovação depois dos 7 dias</h2>
        <p>
          A assinatura é mensal e renova até ser cancelada. Não há fidelidade nem multa. Depois dos 7 dias, o
          cancelamento encerra as cobranças seguintes. O mês já pago não é devolvido em parte.
        </p>
        <p>Dá para cancelar de dois jeitos:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            No portal de cobrança do Stripe. O administrador abre esse portal no painel, em Integrações, pelo botão
            «Adicionar novo número», quando o WhatsApp da conta está conectado. No portal também é possível atualizar o
            cartão. O cancelamento feito lá impede a próxima cobrança. O acesso do período já pago segue até o fim
            desse período.
          </li>
          <li>
            Pelo WhatsApp ou e-mail de suporte, em qualquer plano, inclusive o Essencial e quando o botão do portal não
            aparecer. O pedido feito nesses canais tem o mesmo efeito: a renovação é encerrada no Stripe e o acesso do
            período já pago segue até o fim dele.
          </li>
        </ul>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">4. Cobrança que falha</h2>
        <p>
          Se o Stripe não conseguir cobrar, enviamos um aviso com a data limite para atualizar o pagamento. Depois
          dessa data, a IA e os lembretes automáticos podem ser pausados. Regularizar o pagamento reabre o que o plano
          inclui. Isso não substitui o arrependimento de 7 dias nem gera reembolso do mês em curso.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">5. O que não gera reembolso fora dos 7 dias</h2>
        <p>
          Restrição ou bloqueio do número pela plataforma do WhatsApp, arrependimento depois dos 7 dias e desistência
          no meio do mês já pago não geram devolução proporcional. O aviso aceito no checkout registra que o WhatsApp
          não é integração oficial da Meta. O painel e o link de agendamento continuam disponíveis até o fim do período
          pago.
        </p>
      </section>
    </LegalDocument>
  );
}

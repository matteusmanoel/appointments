import { Link } from "react-router-dom";
import { LegalDocument } from "@/components/LegalDocument";
import { SupportContactLink } from "@/components/SupportContact";
import {
  CANCELLATION_PATH,
  SUPPORT_EMAIL,
  SUPPORT_HOURS_LABEL,
  SUPPLIER_ADDRESS,
  SUPPLIER_CNPJ,
  SUPPLIER_ENCARREGADO,
  SUPPLIER_LEGAL_FORM,
  SUPPLIER_LEGAL_NAME,
  SUPPLIER_SIZE,
  PRIVACY_PATH,
  TERMS_PATH,
} from "@/lib/support-contact";
import { ATTRIBUTION_TTL_MS } from "@/lib/tracking";

const RETENTION_DAYS = Math.round(ATTRIBUTION_TTL_MS / (24 * 60 * 60 * 1000));

export default function Privacidade() {
  return (
    <LegalDocument title="Política de Privacidade" path={PRIVACY_PATH}>
      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">1. Quem é o controlador</h2>
        <p>
          O NavalhIA é operado por {SUPPLIER_LEGAL_NAME}, {SUPPLIER_LEGAL_FORM}, porte {SUPPLIER_SIZE}, CNPJ{" "}
          {SUPPLIER_CNPJ}, com endereço em {SUPPLIER_ADDRESS}. Para a conta da barbearia (cadastro, assinatura e uso do
          painel), esse titular é o controlador.
        </p>
        <p>
          Para os clientes finais da barbearia (agenda e conversas no WhatsApp), a barbearia é a controladora. A
          NavalhIA é operadora: trata esses dados para prestar o serviço contratado.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">2. Encarregado</h2>
        <p>
          O encarregado pelo tratamento é o próprio titular, {SUPPLIER_ENCARREGADO}. Não há encarregado separado. Fale
          pelo e-mail {SUPPORT_EMAIL} ou pelo <SupportContactLink /> ({SUPPORT_HOURS_LABEL}).
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">3. Dados da conta e do contrato</h2>
        <p>Para criar e manter a assinatura, tratamos:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Nome de contato, e-mail, telefone, nome da barbearia e, se informado, CNPJ.</li>
          <li>Senha, guardada só como hash. A senha temporária do primeiro acesso deixa de ser exibida depois do uso.</li>
          <li>
            Plano, situação da assinatura e identificadores do Stripe. O número completo do cartão fica no Stripe; a
            NavalhIA não o armazena.
          </li>
          <li>O aceite do aviso de risco do WhatsApp (texto e versão) e, se você aceitou o banner, a escolha de cookies.</li>
        </ul>
        <p>
          A base legal é a execução do contrato (LGPD, art. 7º, V) e, para documentos de cobrança, o cumprimento de
          obrigação legal (art. 7º, II).
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">4. Dados da barbearia e dos clientes finais</h2>
        <p>Para a agenda e o atendente funcionarem, a conta pode guardar:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>Serviços, preços, profissionais, horários e agendamentos.</li>
          <li>Nome e telefone do cliente da barbearia, o nome que o WhatsApp mostra e, se a sincronização for usada, a foto do contato.</li>
          <li>
            Mensagens necessárias para marcar, remarcar, cancelar, confirmar presença, enviar lembrete ou localização.
            Áudio recebido pode ser transcrito para o atendente entender o pedido.
          </li>
          <li>No plano que usa base de conhecimento, os documentos que a barbearia enviar para orientar as respostas.</li>
        </ul>
        <p>
          A redação da resposta usa um modelo de inteligência artificial (OpenAI). A ação (o horário existe, a vaga
          está livre, o agendamento foi gravado) só é afirmada depois que o sistema confirma. A base legal, perante a
          barbearia, é a execução do contrato. Perante o cliente final, a barbearia define a base e a NavalhIA opera o
          tratamento.
        </p>
        <p>
          Mensagem promocional pode ser interrompida quando o cliente envia um pedido inteiro de recusa, como «PARAR».
          Isso não apaga o agendamento já marcado.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">5. Dados de marketing que tratamos</h2>
        <p>Estes dados só são tratados se você aceitar no banner de cookies:</p>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            Cookies e identificadores dos pixels da Meta e do TikTok (por exemplo <code>_fbp</code>, <code>_fbc</code>{" "}
            e <code>_ttp</code>) e os eventos que enviamos a eles: visita à página inicial, visualização dos planos,
            início de checkout e compra (com plano e valor).
          </li>
          <li>
            Dados de atribuição: os parâmetros UTM (<code>utm_source</code>, <code>utm_medium</code>,{" "}
            <code>utm_campaign</code>, <code>utm_term</code>, <code>utm_content</code>) e os identificadores de clique
            (<code>fbclid</code>, <code>ttclid</code>, <code>gclid</code>) do link pelo qual você chegou. Ficam
            guardados neste navegador por até {RETENTION_DAYS} dias (primeiro e último acesso).
          </li>
          <li>
            Registro da sua escolha: aceite ou recusa, data e hora e a versão do texto do banner, guardados neste
            navegador e também no checkout, se você chegar a ele.
          </li>
        </ul>
        <p>
          Não enviamos aos pixels páginas de login, redefinição de senha, retorno de pagamento, agendamento,
          reagendamento, cancelamento, páginas legais nem o painel. Nesses endereços nenhum evento é disparado.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">6. Para que usamos e em que base legal</h2>
        <p>
          Medir e melhorar nossos anúncios e entender de onde vêm os clientes. A base legal é o seu consentimento
          (LGPD, art. 7º, I), que você pode revogar a qualquer momento. Sem o consentimento nada disso é coletado e o
          serviço funciona normalmente.
        </p>
        <p>
          Conta, agenda, WhatsApp e pagamento usam as bases da seção 3 e da seção 4: contrato e obrigação legal. Não
          usamos os dados da agenda para anúncio.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">7. Com quem compartilhamos</h2>
        <ul className="list-disc space-y-1 pl-6">
          <li>
            <strong>Stripe</strong>: processa a assinatura e o portal de cobrança. Se você aceitou o banner, recebe
            também os dados de atribuição (UTM e identificadores de clique), a escolha de consentimento e a versão do
            texto, gravados no registro do checkout e da assinatura.
          </li>
          <li>
            <strong>Amazon Web Services</strong>: envia os e-mails transacionais (boas-vindas, senha e falha de
            pagamento) pelo SES e, quando a barbearia usa base de conhecimento, guarda os documentos no S3.
          </li>
          <li>
            <strong>OpenAI</strong>: recebe o trecho necessário para redigir a resposta do atendente e para transcrever
            áudio. Não decide a ação de agenda.
          </li>
          <li>
            <strong>Sessão de WhatsApp</strong>: as mensagens saem pela conexão que a barbearia escaneia (Evolution API
            ou Uazapi, conforme o servidor) e trafegam na rede do WhatsApp. Não há integração oficial com a Meta para
            esse atendimento. O risco está nos{" "}
            <Link to={TERMS_PATH} className="underline underline-offset-4">
              Termos de Uso
            </Link>
            .
          </li>
          <li>
            <strong>Vercel</strong>: publica o site.
          </li>
          <li>
            <strong>Meta Platforms</strong> (Facebook e Instagram): recebe os eventos e identificadores do pixel da Meta,
            só com o aceite do banner.
          </li>
          <li>
            <strong>TikTok</strong>: recebe os eventos e identificadores do pixel do TikTok, só com o aceite do banner.
          </li>
        </ul>
        <p>Não vendemos cadastro.</p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">8. Transferência internacional</h2>
        <p>
          Stripe, OpenAI, Amazon Web Services, Vercel, Meta e TikTok podem tratar dados fora do Brasil. Para a
          execução do contrato (pagamento, e-mail, hospedagem do site e resposta do atendente), a transferência ocorre
          porque o serviço que você pediu depende desses operadores (LGPD, art. 33). Para os pixels, a transferência
          acontece com o seu consentimento específico dado no banner e, quando aplicável, com as garantias do art. 33
          da LGPD.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">9. Por quanto tempo</h2>
        <p>
          A atribuição fica neste navegador por até {RETENTION_DAYS} dias. Os cookies seguem os prazos definidos pela
          Meta e pelo TikTok. O registro da escolha fica até você apagar os dados do navegador ou mudar a escolha.
          Dados já enviados ao Stripe seguem o prazo da conta de pagamento.
        </p>
        <p>
          Conta, agenda e conversas ficam enquanto a assinatura estiver ativa, para o serviço funcionar. Depois do
          encerramento, conservamos o que a obrigação legal de cobrança e a defesa de direitos exigirem, e apagamos ou
          anonimizamos o restante quando você pedir e a lei permitir. Não há, nesta política, um prazo fixo em dias
          para apagar o histórico de conversa além dessa regra.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">10. Como mudar ou revogar sua escolha</h2>
        <p>
          Use o link <strong>Cookies</strong> no rodapé do site para reabrir o banner e escolher Recusar. Ao recusar,
          revogamos o consentimento na Meta e no TikTok, apagamos os cookies <code>_fbp</code>, <code>_fbc</code> e{" "}
          <code>_ttp</code> e a atribuição guardada, e recarregamos a página para descarregar os scripts. Você também
          pode apagar cookies e dados do site pelo navegador. Para voltar a aceitar, use o mesmo link.
        </p>
        <p>
          Revogar o cookie não cancela a assinatura. Cancelamento e reembolso estão na{" "}
          <Link to={CANCELLATION_PATH} className="underline underline-offset-4">
            Política de Cancelamento e Reembolso
          </Link>
          .
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">11. Seus direitos</h2>
        <p>
          Pela LGPD (art. 18) você pode pedir confirmação do tratamento, acesso, correção, anonimização, bloqueio ou
          eliminação, portabilidade, informação sobre compartilhamento, e revogar o consentimento. Escreva para{" "}
          {SUPPORT_EMAIL} ou chame o <SupportContactLink />. Você também pode reclamar à Autoridade Nacional de
          Proteção de Dados (ANPD).
        </p>
        <p>
          O cliente final da barbearia pede os direitos primeiro à barbearia, que é a controladora da agenda dele. Se o
          pedido chegar à NavalhIA, encaminhamos à barbearia ou atendemos na parte em que somos operadora.
        </p>
      </section>

      <section className="mt-8 space-y-2">
        <h2 className="text-xl font-semibold">12. Segurança e crianças</h2>
        <p>
          O acesso ao painel usa senha e token. Segredos de integração não são exibidos de novo depois de criados. Nenhuma
          medida elimina todo risco de incidente. O NavalhIA não é dirigido a crianças.
        </p>
      </section>
    </LegalDocument>
  );
}

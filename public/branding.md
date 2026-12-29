---
# MANUAL DE MARCA NAVALHIA — formato para LLMs e pessoas.
# Este bloco YAML tem os valores; o texto abaixo tem as regras de uso. Cores só daqui.
manual: navalhia
versao: 2.0.0
data: 2026-12-29
substitui: "manual de branding 1.x (paleta borgonha, descontinuada)"

marca:
  nome: NavalhIA                # grafia exata: N, I e A maiúsculos
  pronuncia:
    regra: tônica no Á final, sem falar tudo corrido
    texto_para_voz_tts: null    # EM VALIDAÇÃO: não gerar narração com a marca até haver forma aprovada
    reprovadas: ["Navalhía", "navalhiá"]
  categoria: agendamento e gestão para barbearias, com atendente de WhatsApp por IA
  site: https://navalhia.com
  instagram: "@navalh.ia"
  slogan: "Agende. Automatize. Cresça."
  chamada_principal: "Pare de agendar. Comece a atender."
  idioma: pt-BR

cores:
  marca:                        # logo, vídeo, post, anúncio, impresso
    indigo: "#4508FD"
    tinta: "#0A0A0F"            # fundo escuro padrão
    superficie: "#22222E"       # cartão ou balão sobre a tinta
    papel: "#F3F2F8"            # fundo claro
    branco: "#F8F8FC"           # texto sobre tinta ou índigo
    apagado: "#A3A3B4"          # texto secundário sobre tinta
  interface_escura:             # site e aplicativo (tema padrão)
    primary: {hex: "#4D4FEF", hsl: "239 84% 62%", uso: "botão, link, foco, item ativo"}
    background: {hex: "#0A0A0A", hsl: "0 0% 4%"}
    card: {hex: "#121212", hsl: "0 0% 7%"}
    secondary: {hex: "#262626", hsl: "0 0% 15%"}
    accent: {hex: "#252537", hsl: "239 20% 18%", uso: "hover"}
    border: {hex: "#2E2E2E", hsl: "0 0% 18%"}
    foreground: {hex: "#FFFFFF", hsl: "0 0% 100%"}
    muted_foreground: {hex: "#A6A6A6", hsl: "0 0% 65%"}
  interface_clara:              # tema opcional do aplicativo
    primary: {hex: "#272AEC", hsl: "239 84% 54%"}
    background: {hex: "#F9FAFB", hsl: "210 20% 98%"}
    card: {hex: "#FFFFFF", hsl: "0 0% 100%"}
    foreground: {hex: "#1B2232", hsl: "220 30% 15%"}
  estado:                       # só para informar estado na interface
    success: {hex: "#34B277", hsl: "152 55% 45%"}
    warning: {hex: "#F9A91F", hsl: "38 95% 55%"}
    info: {hex: "#2B9DEE", hsl: "205 85% 55%"}
    destructive: {hex: "#D22D2D", hsl: "0 65% 50%"}
  whatsapp: {hex: "#25D366", uso: "só balão ou botão de WhatsApp, com texto #0A0A0F"}
  degrades:
    primario: "linear-gradient(135deg, #1E21EB 0%, #7D3EEA 100%)"
    titulo_site: "linear-gradient(to right, #4D4FEF, #A78BFA)"
  proibidas:
    - {nome: borgonha, hex: ["#7A0C18", "#9A1020"], motivo: "paleta antiga"}
    - {nome: "âmbar/dourado", hex: ["#EAB308", "#D4A853"], motivo: "nunca foi cor da marca"}

contraste:                      # razão WCAG; texto normal pede 4.5, texto grande e ícone 3.0
  "#F8F8FC sobre #0A0A0F": 18.65
  "#FFFFFF sobre #4508FD": 7.76
  "#4508FD sobre #F3F2F8": 6.97
  "#A3A3B4 sobre #0A0A0F": 7.95
  "#FFFFFF sobre #4D4FEF": 5.71
  "#A78BFA sobre #0A0A0A": 7.27
  "#0A0A0F sobre #25D366": 9.96
  "#4D4FEF sobre #0A0A0A": 3.47   # só texto grande e ícone
  "#4508FD sobre #0A0A0F": 2.55   # reprovado para texto

tipografia:
  site:
    titulos: {familia: Space Grotesk, peso: 700}
    texto: {familia: Montserrat, pesos: [400, 500, 600, 700]}
    detalhes: {familia: JetBrains Mono, pesos: [400, 500], uso: "etiqueta e número pequeno"}
  video_e_social:
    titulos: {familia: Montserrat, peso: 500, tracking: "-0.03em"}
    texto: {familia: Montserrat, peso: 500}
  proibido: [fontes com serifa, fontes manuscritas]

logo:                           # nomes dos arquivos publicados em navalhia.com/
  horizontal:
    arquivo: navalhia-logo-header.png
    tamanho_px: [1542, 400]
    fundo_permitido: escuro     # as letras "avalh" são #F6F6F9 e somem no claro
  simbolo:
    arquivo: logo-v5.png
    tamanho_px: [1254, 1254]
    fundo_permitido: [escuro, claro]   # nunca sobre índigo
  previa_de_link: og-image.png
  nao_existe_ainda: [versão horizontal para fundo claro, versão vetorial]
  nao_usar: [logo-v1.png, logo-v2.png, logo-v3.png, logo-v4.png, logo-named-dark-v2.png]

forma:
  raio_base: 0.625rem           # 10px
  raio_cartao_site: 1rem
  estilo: superfícies escuras, borda fina e um único destaque índigo

linguagem:
  tom: [direto, profissional, seguro, orientado a resultado]
  usar: {quem_atende: ["atendente", "assistente"], ausencia: ["falta", "horário furado"]}
  proibido: ["secretária", "secretária virtual", "no-show"]
  cta_social: "navalhia.com · link na bio"
---

# Manual de marca NavalhIA

## Como usar este arquivo

1. Descubra o meio: **interface** (site, aplicativo, e-mail) ou **peça de marca** (vídeo, post, anúncio, impresso).
2. Pegue as cores do grupo certo: `cores.interface_escura` para interface, `cores.marca` para peça de marca.
3. Se um valor não estiver aqui, não invente: use o mais próximo da lista ou pergunte.
4. Antes de entregar, passe pela lista de conferência no fim.

## Essência

A NavalhIA cuida da agenda da barbearia enquanto o barbeiro corta. Une a navalha, símbolo clássico do ofício, à automação.

- **Ideia central:** eficiência com tradição.
- **Missão:** automatizar a gestão da barbearia sem perder a essência do cuidado masculino tradicional.
- **Público:** donos de barbearia e barbeiros autônomos.
- **Valores:** profissionalismo, eficiência, simplicidade, estética masculina premium e tecnologia aplicada ao negócio.
- **Percepção desejada:** autoridade, modernidade, organização, controle e crescimento.

## Cor

O índigo é a única cor de destaque. O resto é quase preto, quase branco e cinza.

**Existem dois índigos, cada um com seu lugar:**

| Token | Hex | Onde |
|---|---|---|
| `cores.marca.indigo` | `#4508FD` | Logo, vídeo, post, anúncio, impresso |
| `cores.interface_escura.primary` | `#4D4FEF` | Botão, link e foco no site e no aplicativo |

O da interface é mais claro para aparecer melhor sobre fundo escuro. Não troque um pelo outro e não recolora a logo.

- **Fundo padrão:** escuro. Em vídeo, planos claros (`papel`) ou índigo cheio podem alternar com os escuros.
- **Botão principal:** fundo índigo e texto branco.
- **Texto índigo sobre fundo escuro:** não use `#4508FD`. Com `#4D4FEF`, só texto grande ou ícone. Para texto pequeno, use branco ou `#A78BFA`.
- **Texto índigo sobre fundo claro:** pode usar `#4508FD`.
- **Violeta:** só dentro dos degradês, em apoios da interface ou como texto pequeno sobre fundo escuro. Não é uma segunda cor de marca.
- **Verde:** só em balão ou botão de WhatsApp e em estado de sucesso.
- **Vermelho e laranja:** só para erro, alerta ou o lado "antes" de uma comparação.

## Logo

O "N" é uma navalha aberta. "N" e "IA" são índigo; "avalh" é quase branco.

- Use sempre o arquivo original. Não redesenhe, não digite o nome com uma fonte parecida e não gere a logo por IA.
- Não distorça, gire, contorne nem mude as cores.
- Deixe em volta um respiro igual à altura do "N".
- Fundo claro: use só o símbolo, porque a versão horizontal some.
- Fundo índigo: não aplique a logo. Escreva "navalhia.com" em branco ou troque o fundo.
- Mantenha a transparência ao converter o símbolo. Sem o canal alfa aparece um quadriculado cinza.

## Tipografia

- **Site e aplicativo:** Space Grotesk nos títulos de destaque, Montserrat no texto e JetBrains Mono em etiquetas e números pequenos.
- **Vídeo e redes:** só Montserrat, peso médio, com letras levemente próximas.
- Frases em caixa normal. Caixa alta só em etiqueta curta.

## Imagem e movimento

- **Fotografia:** barbearia real, ambiente escuro, alto contraste e luz índigo ou violeta como único acento.
- **Objetos da marca:** tesoura, navalha, cadeira e poste de barbeiro. As cores do poste podem ser as naturais.
- **Movimento:** um gesto do ofício conduz a cena, como a tesoura que corta e abre o próximo plano.
- **Telas simuladas:** conversa ou painel fictício leva o selo "Exemplo ilustrativo".

## Linguagem

Fale da dor do barbeiro, mostre o benefício e faça a oferta. Frases curtas, sem jargão técnico e sem excesso de gíria.

Exemplos aprovados ou publicados:

- Pare de agendar. Comece a atender.
- Agende. Automatize. Cresça.
- Seu cliente mandou mensagem. Você estava com a tesoura na mão.
- Sua barbearia precisa girar. Você só precisa atender.

Regras de conteúdo:

- Não invente depoimento, número ou métrica.
- Preços e recursos mudam: confira na página de planos antes de cada peça.
- O atendente de WhatsApp começa no plano Profissional. Peça que mostra o atendente não anuncia o preço do Essencial como ponto de partida.
- Toda chamada para ação leva a navalhia.com.

## Conferência antes de entregar

- [ ] O destaque é índigo, no tom certo para o meio.
- [ ] Não há borgonha, âmbar ou dourado como cor da marca.
- [ ] Nenhum texto pequeno está em índigo sobre fundo escuro.
- [ ] A logo é o arquivo original, em fundo permitido.
- [ ] O nome está escrito "NavalhIA" e, se houver narração, a pronúncia foi aprovada de ouvido.
- [ ] Não aparece nenhuma palavra de `linguagem.proibido`.
- [ ] Tela simulada tem o selo "Exemplo ilustrativo".

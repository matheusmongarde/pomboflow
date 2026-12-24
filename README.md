<div align="center">

<img src="public/marca.svg" width="112" alt="PomboFlow" />

# PomboFlow

**Seu e-mail virou CRM. Grátis, aberto e rodando no seu PC ou VPS.**

Caixa de entrada, funil, disparos, automações e IA no mesmo lugar, sem mensalidade.

[![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-22c55e?style=flat-square)](./LICENSE)
[![Node 22.13+](https://img.shields.io/badge/node-22.13%2B-3b82f6?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org)
[![React 19](https://img.shields.io/badge/react-19-4f46e5?style=flat-square&logo=react&logoColor=white)](https://react.dev)
[![E-mail](https://img.shields.io/badge/e--mail-SMTP%20%2B%20servidor%20pr%C3%B3prio-ff9d5c?style=flat-square)](#mandar-de-verdade)
[![MCP](https://img.shields.io/badge/MCP-Claude%2C%20Codex%20e%20outros-111318?style=flat-square)](#ligar-a-ia-que-você-já-usa)

<br />

<a href="#instalação-rápida"><img src="https://img.shields.io/badge/%E2%AC%87%20Como%20instalar-111318?style=for-the-badge" alt="Como instalar" height="44" /></a>
&nbsp;
<a href="https://x.com/mongarde?_intent=follow"><img src="https://img.shields.io/badge/Follow%20%40mongarde-ff9d5c?style=for-the-badge&logo=x&logoColor=white" alt="Seguir @mongarde no X" height="44" /></a>

</div>

## 🚧 Pedágio

O PomboFlow é grátis. O pedágio não custa nada, só faz isso aqui antes de instalar:

- [ ] [Seguir o @mongarde no X](https://x.com/mongarde?_intent=follow)
- [ ] [Se inscrever no YouTube](https://www.youtube.com/@mongarde)
- [ ] [Seguir o @mongarde_ no Instagram](https://www.instagram.com/mongarde_/)
- [ ] ⭐ Dar uma estrela aqui no PomboFlow

## Instalação rápida

Precisa do [Node.js](https://nodejs.org) 22.13 ou mais novo.

```bash
git clone https://github.com/matheusmongarde/pomboflow.git
cd pomboflow
npm ci
npm run build
npm start
```

Abra <http://127.0.0.1:4280> e crie a conta. O **modo treino** já vem ligado: dá para usar tudo, inclusive simular respostas, sem nenhum e-mail sair da máquina.

Prefere Docker? Veja [Docker](#docker).

### Como atualizar

Dentro da pasta, com ele parado:

```bash
cp -r data data-backup
git pull
npm ci
npm run build
npm start
```

## Sobre

CRM de e-mail para qualquer negócio. Você usa a conta que já tem (SMTP) ou monta o próprio servidor numa VPS, com quantos domínios, endereços, pessoas e chaves quiser. Os dados ficam num arquivo SQLite na sua máquina.

## O que o sistema reúne

- **Lista do dia**: quem responder primeiro, com o motivo, prazos que viram lembrete e cliente que está esfriando. Sem IA.
- **Assuntos** percebidos por regras que você ajusta e testa na tela, sem IA.
- **Conversas** com cada cliente, **funil** em quadro com regras por etapa, aviso de cliente esfriando e ficha com histórico.
- **Fila em quadro**: arraste para pausar, enviar agora, cancelar ou tentar de novo.
- **Programação** por dia, semana ou mês, com arrastar, aviso de conflito, feriado e capacidade; **disparos** com ritmo por hora, público por regras e teste de dois assuntos.
- **Automações** em fluxograma: qualquer regra de negócio, chamada a outros sistemas e quantas pessoas estão em cada passo.
- **Google Agenda**: marque a reunião na conversa ou mande um link para o cliente escolher o horário. Aceita almoço, férias, datas especiais, feriados e limite por dia.
- **IA opcional**, desligada por padrão: Claude com a sua chave ou um modelo local.
- **Modelos** montados em blocos, em HTML ou importados de um arquivo `.html`, com blocos por condição, conferência antes do envio e histórico de versões.
- **Relatórios**: quantos saíram por dia, quem recebeu, quem não recebeu e por quê, e o **gargalo** do envio até virar cliente, com a lista de quem está em cada ponto.
- **Claude** pelo MCP, **API** compatível com o SDK do Resend, e webhooks. A ligação com o **ZapFlow** (WhatsApp) vem em breve.
- **Endereços à vontade** no seu domínio, cada um com a própria caixa.

## Mandar de verdade

**Pelo SMTP que você já tem.** Em Conexões, escolha o provedor. No Gmail é preciso uma *senha de app*. Os limites diários do provedor continuam valendo.

**Pelo seu servidor.** Precisa de VPS com IP fixo, porta 25 de saída liberada e um domínio. Em Conexões, "Montar servidor" mostra cada registro de DNS (SPF, DKIM, DMARC, MX), copia o valor certo e confere. Se já existir um SPF, ele junta em vez de trocar.

Domínio novo cai no spam no começo, mesmo com tudo certo. Comece com poucos e-mails por dia, para gente que vai responder, e suba aos poucos.

## Num servidor (VPS)

O programa roda sem root, então recebe na porta 2525 e o sistema redireciona a 25 para ela. O painel fica só na máquina, atrás de um proxy com HTTPS.

1. Clone o projeto em `/opt/pomboflow`, rode `npm ci && npm run build` e crie um usuário só para ele: `useradd --system --home /opt/pomboflow pomboflow`.
2. Crie a pasta dos dados: `install -d -o pomboflow -g pomboflow -m 700 /var/lib/pomboflow`.
3. Use o serviço de exemplo: `cp exemplos/pomboflow.service /etc/systemd/system/` e `systemctl enable --now pomboflow`.
4. Aponte um subdomínio para o painel, com HTTPS. No Caddy basta:

   ```
   crm.seudominio.com {
     reverse_proxy 127.0.0.1:4280
   }
   ```

5. Ao abrir de fora pela primeira vez, ele pede o **código de instalação**, que aparece em `journalctl -u pomboflow`.
6. Para receber e-mails, redirecione a porta e libere no firewall:

   ```bash
   iptables -t nat -A PREROUTING -p tcp --dport 25 -j REDIRECT --to-ports 2525
   ```

   Com o Cloudflare na frente do painel, nada muda na configuração: o programa reconhece os endereços dele e conta as tentativas de senha pela pessoa certa. O e-mail não passa pelo Cloudflare, então o endereço da VPS aparece no MX: feche a porta 443 no firewall para quem não for do Cloudflare (lista em cloudflare.com/ips).

   Essa regra some ao reiniciar; guarde com `iptables-persistent`. Se já existe outro servidor de e-mail na VPS, ele usa a porta 25: não rode os dois.
7. O DNS reverso (PTR) é trocado no painel de quem aluga a VPS, não no do domínio.

### Docker

```bash
docker build -t pomboflow .
docker run -d --name pomboflow -e ATRAS_DE_PROXY=uniquelocal -p 127.0.0.1:4280:4280 -p 25:2525 -v pomboflow:/dados pomboflow
```

## Ligar a IA que você já usa

Em "IA e API", escolha o programa e crie uma chave: o texto sai pronto para Claude Code, Claude, Codex, OpenClaw, Cursor, VS Code, Antigravity, Gemini CLI, OpenCode e qualquer outro que aceite MCP por HTTP com chave. O app do Claude só alcança endereço público com https. O site do ChatGPT exige OAuth, que ainda não existe aqui: use o Codex. Exemplo no Claude Code:

```bash
claude mcp add --transport http pomboflow http://127.0.0.1:4280/mcp --header "Authorization: Bearer SUA_CHAVE"
```

Para a IA de dentro do painel (rascunho, tradução, Piloto), em IA e API, IA que escreve: Claude, OpenAI, Gemini, OpenRouter, Groq, DeepSeek, Mistral, xAI, outra que fale o formato da OpenAI ou um modelo na sua máquina.

Aí é só pedir: criar modelo, mandar e-mail, ver quem não respondeu, montar automação, cadastrar domínio e saber o que falta no DNS. Senha de SMTP só entra pelo painel, para não passar pela conversa.

## Usar pelo código

O SDK do Resend funciona trocando o endereço:

```js
import { Resend } from 'resend';
const email = new Resend('SUA_CHAVE', { baseUrl: 'http://127.0.0.1:4280/api/v1' });
await email.emails.send({ from: 'Loja <oi@seudominio.com>', to: 'cliente@empresa.com', subject: 'Oi', html: '<p>Tudo certo?</p>' });
```

A lista completa está no painel e em `/api/v1/openapi.json`.

## O que cada estado quer dizer

| Estado | Significado |
| --- | --- |
| Entregue | O servidor da pessoa aceitou (servidor próprio). |
| Aceito pelo provedor | O seu SMTP aceitou enviar. Se voltar, o aviso chega depois. |
| Tentando de novo | Recusa temporária. São 6 tentativas em cerca de 9 horas. |
| Não saiu / Voltou | Recusa definitiva, com o motivo. Endereço que não existe fica bloqueado. |
| Incerto | A conexão caiu na confirmação. Não reenvia sozinho, para não duplicar. |

Nenhum deles diz se caiu na caixa de entrada ou no spam. Para isso existe a medição de abertura e clique, abaixo.

## Abertura e clique

Precisa do endereço público do painel. A abertura é sempre um palpite: alguns leitores escondem, outros abrem sozinhos. Por isso a tela diz "provavelmente abriu". O clique é bem mais confiável. Robôs conhecidos e tudo que acontece nos primeiros segundos ficam fora da conta, e o endereço de internet da pessoa não é guardado. Dá para medir só disparos ou desligar em Ajustes, Envio e leitura.

## Criar a sua própria API

Em Automações, um fluxo que começa por "Outro sistema chamou (API)" ganha um endereço e vira ferramenta no MCP:

```bash
curl https://crm.seudominio.com/api/v1/flows/novo-lead \
  -H "Authorization: Bearer SUA_CHAVE" -H "Content-Type: application/json" \
  -d '{"contact":{"email":"cliente@empresa.com","name":"Ana"},"data":{"plano":"anual"}}'
```

O passo "Devolver resposta" define o que volta. O passo "Chamar outro sistema" usa `{{segredo.nome}}`: a chave fica cifrada em IA e API, Segredos, e só sai para o site cadastrado com ela. Fluxos não alcançam a rede interna, a menos que você libere.

## Google Agenda

Em Ajustes, Agenda, há o passo a passo. Você cria um cliente OAuth no seu próprio Google Cloud e cola o ID e a chave secreta. Horário ocupado não é oferecido, e se o Google não responder nada é marcado.

## IA

Desligada por padrão. Com o Claude, o texto da conversa sai da sua máquina e vai para a Anthropic; o Opus 5.6 exige guardar os dados por 30 dias. Se o modelo recusar um pedido, outro modelo da Anthropic pode responder no lugar. Com um modelo local (Ollama, LM Studio), fica onde ele roda. A IA só usa a conversa e o que você escrever em IA e API, tem limite por dia e por conversa, e deixa com você quando não sabe ou quando colocaria um link que você não informou.

## O Piloto

A IA cuida da caixa: lê o que chega, separa em caixas de trabalho, responde o que sabe e chama você no resto. Nasce desligado.

- **Até onde vai:** só organiza, deixa a resposta pronta ou responde sozinho. Responder sozinho precisa estar liberado no geral e também na caixa.
- **Quem pilota:** a IA ligada em IA e API, que trabalha o dia todo, ou o seu Claude conectado pelo MCP, que trabalha enquanto estiver aberto. No Claude Code: `/loop 5m Cuide da minha caixa no PomboFlow: chame pegar_trabalho, decida cada conversa com tratar_conversa e repita até vir vazio.`
- **O que segura uma resposta:** número ou prazo sem origem, link que não é seu, anexo, remetente duvidoso, reembolso, justiça, os assuntos que você marcar, o limite do dia e o de respostas seguidas. Ela fica pronta, com o motivo.
- **Desfazer:** a resposta espera alguns minutos antes de sair. Se o cliente escrever nesse meio-tempo, ela é cancelada e pensada de novo. "Parar tudo" segura o que ainda não saiu.
- **O que ele não sabe:** vira uma pergunta. Você responde uma vez e ele aprende.
- **O que nunca faz:** apagar, escrever para outro endereço, criar disparo ou mudar valor.

## A caixa de e-mail

A lista ocupa a tela toda, com 50 e-mails por página. Ao abrir um e-mail ela encolhe para o lado. A entrada tem quatro abas: Principal, Promoções, Social e Atualizações. Se algo cair na aba errada, mova: os próximos desse remetente seguem a sua escolha.

O e-mail aparece sozinho, sem atualizar a página: o programa mantém uma ligação aberta com cada conta (IMAP IDLE) e o provedor avisa na hora. Se a ligação cair, ele volta sozinho e confere a caixa de minuto em minuto.

**Novo** marca o que chegou desde a sua última visita à aba. **Importante** aparece sozinho em quem tem pressa, reclama ou quer fechar, e você pode marcar ou desmarcar.

**Inscrições** junta todo mundo que manda e-mail em lista. O cancelamento usa o jeito que o remetente oferece: um clique, e-mail ou a página dele. Nada é cancelado sem você clicar. **Bloquear** manda os próximos direto para o spam.

Entrada, Favoritos, Enviados, Rascunhos, Arquivados, Promoções, Spam e Lixeira, mais os marcadores que você criar. Mover alguém para Spam, Promoções ou Entrada ensina: os próximos e-mails dessa pessoa seguem a mesma pasta. Lixeira e spam somem sozinhos depois de 30 dias.

Se a conta também recebe (IMAP), o que você arquiva, exclui ou marca como spam se repete na caixa do provedor, e o que você envia ganha cópia em Enviados. Desfazer devolve para a pasta de origem. Nada é apagado de vez lá, e disparos e automações não geram cópia. Marcadores, Promoções e favoritos ficam só aqui. Dá para desligar em Ajustes.

Proteção do que chega:

- **Anexos:** programas ficam bloqueados, mesmo disfarçados de PDF ou dentro de um zip. Arquivo com macro ou senha avisa antes de baixar.
- **Links:** quando o texto mostra um site e o link leva para outro, aparece um aviso antes de abrir.
- **Fotos:** quem busca é o servidor, sem mostrar o seu endereço a quem enviou. No spam elas ficam fechadas.
- **Antivírus (opcional):** ligue um ClamAV e use `CLAMD=127.0.0.1:3310`. Sem ele, vale só a conferência acima, que não substitui um antivírus.

## Assinatura, resposta automática e limpeza

Os três ficam em Ajustes. A resposta automática e a limpeza nascem desligadas e também têm chave em Automações, no bloco "Ligue e pronto".

- **Assinatura:** uma por endereço, com nome, cargo, contato, logo e cor. A logo vai dentro do e-mail. Dá para usar só em e-mails novos e deixar as respostas limpas.
- **Resposta automática:** avisa na hora que o contato chegou. Tem textos prontos, texto por assunto, horário de atendimento e recesso. A conversa continua não lida e esperando você. Cada pessoa recebe uma vez a cada 7 dias (você muda), com teto de 100 por hora. Robô, lista, spam, remetente falso e quem já está conversando com você não recebem.
- **Limpeza:** promoção, rede social e aviso saem da caixa depois do prazo, para a lixeira ou para o arquivo. Vale por aba ou por remetente. A Principal nunca entra. Favorito, importante, marcado, com anotação, com lembrete, com anexo ou respondido fica. Dá para desfazer cada limpeza por 30 dias.
- **Testar um fluxo:** o botão Testar mostra cada passo com o texto pronto e a hora em que aconteceria. Nada sai e nada fica gravado.

## Cópia de segurança

Sai sozinha uma vez por dia, em `data/copias` (ou `PASTA_COPIAS`, de preferência em outro disco): banco, anexos e a `.chave`, que abre as senhas guardadas. Ficam as de 7 dias e uma por semana, por 4 semanas. Em **Ajustes, Cópia de segurança** dá para fazer na hora, mudar o prazo e baixar o arquivo, que pede a senha de novo. Guarde o arquivo num lugar só seu.

Para voltar: pare o programa e rode `npm run restaurar -- data/copias/AAAA-MM-DD-HHMMSS` (ou o `.tgz` baixado). O que estava antes fica guardado em `data/antes-de-restaurar-…`. O que estava na fila vira "incerto" e as automações voltam desligadas, para nada ser enviado duas vezes.

## Entrar em duas etapas

Opcional, em **Ajustes, Minha conta**: senha e código do aplicativo autenticador. Perdeu o celular e os códigos de reserva? `npm run desligar-etapas -- voce@seudominio.com`.

## Idiomas

Português, inglês e espanhol, em **Ajustes, Idioma**: cada pessoa escolhe o seu, e o dono escolhe o das páginas que o cliente abre. O código continua todo em português: `idiomas/transforma.mjs` acha os textos na hora de montar e `idiomas/en.json` e `es.json` guardam a tradução. Mudou um texto? `npm run idiomas` mostra o que falta traduzir. O reconhecimento de assuntos ("pediu preço", "reclamou") usa palavras em português; outras línguas entram pela lista em **Ajustes, Assuntos**.

Com a IA ligada, o botão **Traduzir** mostra o e-mail recebido no seu idioma, e **No idioma da pessoa** traduz a sua resposta antes de enviar.

Esqueceu a senha do painel? Clique em **Esqueci a senha** na tela de entrar: o código aparece no computador onde o programa roda. Pelo terminal: `npm run redefinir-senha -- voce@seudominio.com`.

## Desenvolver

```bash
npm start          # servidor na 4280
npm run dev        # telas na 5180
npm run typecheck
```

O nome e o slogan ficam em `marca.json`. Variáveis: `PORT`, `HOST`, `PASTA_DADOS`, `ATRAS_DE_PROXY=1`, `CLAMD`.

## Ainda não tem

Mais de uma empresa na mesma instalação e a ligação com o ZapFlow.

## Tecnologias

- **Interface:** React 19, TypeScript e Vite.
- **Servidor:** Node.js, Express 5 e módulos ES.
- **Dados:** SQLite, que já vem no Node.
- **E-mail:** SMTP, IMAP e DKIM, com servidor próprio opcional.

## Comandos

| Comando | Uso |
| --- | --- |
| `npm start` | Liga o servidor e abre o painel na porta 4280. |
| `npm run build` | Monta as telas. |
| `npm run dev` | Telas em desenvolvimento, na 5180. |
| `npm run redefinir-senha -- email` | Cria uma senha nova. |
| `npm run desligar-etapas -- email` | Desliga as duas etapas de quem perdeu o celular. |
| `npm run restaurar -- cópia` | Volta uma cópia de segurança. |

## Dados e segurança

- Tudo mora em `data/`: o banco, os anexos e a `.chave`, que abre as senhas guardadas. **Nunca publique essa pasta.**
- Sem a `.chave`, as senhas guardadas não abrem mais. Faça cópia da pasta inteira.
- Chaves de API e do MCP valem como senha. Crie uma para cada uso e desligue a que não usar.

## Licença e créditos

[MIT](./LICENSE).

O pombo usa o motor de volume e movimento do Open Bot Avatar (MIT, Dominik Scholz), em `src/pombo/open-bot-avatar`, com a licença original junto. A letra é a Onest (SIL Open Font License).

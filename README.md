# Agente de Projetos — WhatsApp + HUD

Você manda mensagens no WhatsApp contando o que aconteceu nos projetos; um agente (Claude) organiza e grava tudo num banco de dados. Quando quiser saber algo, é só perguntar no WhatsApp. A **HUD** (painel web) mostra todos os projetos em cards; clicando num card você vê e edita tudo do projeto.

```
Você (WhatsApp) ──► WhatsApp Cloud API (Meta) ──► Edge Function "whatsapp" (Supabase)
                                                     │  Claude decide o que fazer e usa ferramentas:
                                                     │  registrar · buscar · resumo · atualizar …
                                                     ▼
                                          Banco Postgres (Supabase)  ◄── HUD (GitHub Pages)
                                                                          login + edição + tempo real
```

**Exemplo**

> **Você:** Projeto BESS Solturi: comprei o cabeamento CC e CA na Prysmian, R$ 48.750, entrega dia 15
>
> **Agente:** ✅ Registrado em *BESS Solturi*:
> • Compra de cabeamento CC e CA — Prysmian
> • R$ 48.750,00 · entrega prevista 15/12/2026

> **Você:** quanto já gastei no BESS e o que chega essa semana?
>
> **Agente:** *BESS Solturi* — custo lançado R$ 1.549.750,00 (84% do orçamento) …

---

## O que tem neste repositório

| Pasta | O que é |
|---|---|
| `docs/` | A HUD (site estático, publicado pelo GitHub Pages) |
| `supabase/schema.sql` | Tabelas, visão de resumo, segurança (RLS) e tempo real |
| `supabase/functions/whatsapp/index.ts` | O agente: recebe o WhatsApp, conversa com o Claude, grava no banco e responde |
| `.github/workflows/deploy-agente.yml` | Checa o código e publica o agente no Supabase a cada push |

A HUD já funciona sem nada configurado, em **modo demonstração** (dados de exemplo salvos só no seu navegador).

---

## Passo a passo de configuração (≈ 30 min, tudo pelo navegador)

### 1. Banco de dados — Supabase (grátis)

1. Crie uma conta em <https://supabase.com> e um projeto novo (região *South America (São Paulo)*).
2. Vá em **SQL Editor → New query**, cole todo o conteúdo de [`supabase/schema.sql`](supabase/schema.sql) e clique **Run**.
3. Vá em **Authentication → Users → Add user → Create new user** e crie seu login (e-mail + senha) para a HUD.
4. Em **Authentication → Sign In / Providers**, desligue **Allow new users to sign up** (assim ninguém mais cria conta).
5. Anote três dados (o painel do Supabase muda de lugar com frequência; qualquer um destes caminhos serve):
   - **Project ref:** o código na barra de endereço do navegador, `supabase.com/dashboard/project/`**`abcdefghijklmnop`** (também em **Project Settings → General → Project ID**).
   - **Project URL:** `https://` + o Project ref + `.supabase.co` (também aparece no botão **Connect**, no topo do projeto, ou em **Project Settings → Data API**).
   - **Chave pública:** **Project Settings → API Keys** → copie a **Publishable key** (`sb_publishable_...`), ou, na aba **Legacy API Keys**, a **anon public**. Qualquer uma das duas funciona.
   - ⚠️ Nunca use a **Secret key** / **service_role** na HUD: ela ignora a segurança do banco.

### 2. Ligar a HUD ao banco

Edite [`docs/config.js`](docs/config.js) (pode ser direto no GitHub, no ícone de lápis) e preencha:

```js
window.HUD_CONFIG = {
  SUPABASE_URL: "https://SEU-PROJETO.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_...",   // Publishable key (ou a "anon public", que começa com eyJ...)
};
```

Essa chave é feita para ficar pública: sem login, o banco não entrega nada (RLS).

### 3. Chave do Claude

Crie uma chave em <https://console.anthropic.com> → **API Keys** (precisa de créditos na conta).

### 4. WhatsApp — WhatsApp Cloud API (oficial da Meta)

1. Em <https://developers.facebook.com/apps> crie um app do tipo **Business** e adicione o produto **WhatsApp**.
2. Em **WhatsApp → API Setup** (ou **Quickstart / Configuração da API**) você recebe um número de teste e o **Phone number ID**. Ainda nessa tela, no campo **To / Para**, clique em **Manage phone number list / Gerenciar lista de números**, adicione o seu celular e confirme com o código que chega no WhatsApp.
   - Não use **App Roles → Test Users / Usuários de teste**: isso é outra coisa, vem desabilitado e não é necessário.
   - Para usar um número próprio definitivo, adicione-o nessa mesma tela (o número não pode estar em uso no app WhatsApp comum).
3. Gere um **token permanente**: Business Settings → **System users** → crie um usuário admin → *Generate token* com as permissões `whatsapp_business_messaging` e `whatsapp_business_management`.
4. Em **App settings → Basic**, copie o **App secret** (opcional, mas recomendado).

### 5. Segredos do agente (Supabase)

Em **Supabase → Edge Functions → Secrets**, adicione:

| Nome | Valor |
|---|---|
| `ANTHROPIC_API_KEY` | chave do passo 3 |
| `WHATSAPP_TOKEN` | token permanente do passo 4 |
| `WHATSAPP_PHONE_ID` | Phone number ID |
| `WHATSAPP_VERIFY_TOKEN` | uma senha qualquer inventada por você (ex: `minha-verificacao-123`) |
| `ALLOWED_NUMBERS` | seu celular com DDI e DDD, só números (ex: `5551999998888`). Vários: separe por vírgula |
| `META_APP_SECRET` | App secret (opcional) |

> **Importante:** sem `ALLOWED_NUMBERS`, qualquer pessoa que mandar mensagem para o número do bot consegue ler e alterar seus dados.

### 6. Publicar o agente

**Opção A — automático pelo GitHub (recomendado):**
1. Crie um token em <https://supabase.com/dashboard/account/tokens>.
2. No GitHub, vá em **Settings → Secrets and variables → Actions → New repository secret** e crie:
   `SUPABASE_ACCESS_TOKEN` (o token) e `SUPABASE_PROJECT_REF` (o Project ref).
3. Em **Actions → Agente WhatsApp → Run workflow**. A cada alteração em `supabase/` ele publica de novo.

**Opção B — manual:** Supabase → **Edge Functions → Deploy a new function → Via editor**, nome `whatsapp`, cole o conteúdo de `supabase/functions/whatsapp/index.ts`, publique e, nos detalhes da função, **desligue "Enforce JWT verification"**.

A URL do agente fica: `https://SEU-PROJETO.supabase.co/functions/v1/whatsapp`

### 7. Conectar o webhook

No app da Meta: **WhatsApp → Configuration → Webhook → Edit**
- **Callback URL:** a URL do passo 6
- **Verify token:** o mesmo `WHATSAPP_VERIFY_TOKEN`
- Clique **Verify and save** e depois, em *Webhook fields*, assine **messages**.

Pronto: mande "oi, quais projetos eu tenho?" para o número do bot.

---

## Como usar no dia a dia

Fale naturalmente. Alguns exemplos:

- `Novo projeto: Usina FV Boa Vista, cliente Agro Boa Vista, orçamento 4,2 milhões, previsão março`
- `BESS Solturi: paguei 96 mil pra Construtora Delta pela base civil, termina sexta`
- `Tarefa no BESS: emitir ART até dia 5`
- `O cabeamento do BESS chegou hoje` → o agente marca a entrega como concluída
- `O que está atrasado?` · `Resumo do BESS Solturi` · `Quanto gastei com a Prysmian?`
- `Corrige o valor do PCS para 279 mil` · `Exclui a nota sobre a reunião de ontem` (ele pede confirmação)
- `Lembrete urgente no BESS: cobrar NF da Prysmian amanhã` · `A ART do BESS está aguardando o cliente`
- `O BESS está aguardando a chegada do material` · `Começamos a compra complementar do BESS` → muda o **processo atual** do projeto
- `Cria o processo "Aguardando vistoria da prefeitura"` · `Renomeia o processo X para Y` · `Exclui o processo X` (ele pede confirmação)
- `Etapa no BESS: montagem dos containers de 10 a 24/12` · `Agenda visita técnica no BESS dia 10 às 14h` · `Como está o cronograma do BESS?` · `O que está adiantado?` → **cronograma**

**Processo atual:** cada projeto mostra em que etapa está (ex.: compra de material inicial, aguardando chegada de material, aguardando liberação por terceiro, compra de material complementar). Toda resposta do agente sobre um projeto traz a linha `Processo atual: …` com a data em que ele entrou nessa etapa. A lista é editável: pelo WhatsApp, na HUD pelo botão **Processos** (renomear, mudar a ordem, excluir, adicionar) ou escolhendo **Outro…** no seletor do projeto. Uma etapa nova citada no WhatsApp entra na lista sozinha.

**Arquivos:** mande foto, PDF, planilha ou qualquer documento no WhatsApp (até 50 MB). Ele fica guardado no Supabase Storage e anexado a um registro do projeto. Use a legenda para dizer o que é, ex.: `NF do cabeamento do BESS, lança como compra`. O agente lê fotos, PDFs e arquivos de texto: de uma nota fiscal ou orçamento ele tira valor, fornecedor e data e, se a legenda não disser o que lançar, confirma com você antes de gravar. Word, Excel e outros formatos são guardados, mas o agente não lê o conteúdo. Para pedir de volta: `me manda a NF do cabo do BESS`.

**Tipos de registro:** compra, serviço, despesa, entrega, tarefa, lembrete, marco, reunião, problema, documento, contato, nota, etapa (do cronograma) e agendamento.
**Etiquetas:** urgente, importante, aguardando (vazio = normal).
**Status:** pendente, em andamento, concluído, atrasado, cancelado. Itens com prazo vencido aparecem como atrasados automaticamente.
**Custo lançado** = soma de compras, serviços e despesas (exceto cancelados).

## HUD

- **Central:** KPIs (projetos ativos, custo, prazos em 7 dias, atrasados), busca, filtro por status e um card por projeto (status, tarefas, custo × orçamento, próximo prazo).
- **Tarefas e lembretes (na Central):** lista de tudo que está em aberto em todos os projetos, com filtros (urgentes, importantes, aguardando, atrasados, próximos 7 dias, últimos lançamentos). Botões **+ Tarefa**, **+ Lembrete** e **+ Lançamento**; ✓ conclui o item e ✎ altera qualquer item já lançado.
- **Atualização de dezembro/2026:** para usar lembretes e etiquetas num banco criado antes, rode uma vez [`supabase/atualizacao-lembretes.sql`](supabase/atualizacao-lembretes.sql) no SQL Editor.
- **Processo atual:** o card mostra o processo de cada projeto; na tela do projeto, troque pelo seletor ao lado de "Processo atual". Num banco criado antes, rode uma vez [`supabase/atualizacao-processos.sql`](supabase/atualizacao-processos.sql) no SQL Editor (antes disso a HUD funciona, só sem os processos).
- **Anexos:** os arquivos de cada registro aparecem embaixo da descrição; clique para abrir (fotos e PDFs abrem no navegador, os demais baixam). No formulário do registro, **📎 Anexar arquivos** envia novos e **×** remove. Num banco criado antes, rode uma vez [`supabase/atualizacao-anexos.sql`](supabase/atualizacao-anexos.sql) no SQL Editor: ele cria a pasta privada `anexos` no Storage.
- **Cronograma (no projeto):** compacto, mostra as próximas duas semanas, as barras das etapas e os contadores de atrasos, adiantamentos, prazos em 7 dias e agendamentos. Clique nele para abrir o completo: calendário do mês (clique no **+** de um dia para agendar) ou **linha do tempo** das etapas, mais as listas de atrasos (em aberto e concluídos depois do prazo), adiantamentos (concluídos antes do prazo), próximos prazos e agendamentos. Etapas têm início e término; agendamentos têm data e hora; a data de conclusão é marcada sozinha ao concluir. Lembretes ficam fora do cronograma. Num banco criado antes, rode uma vez [`supabase/atualizacao-cronograma.sql`](supabase/atualizacao-cronograma.sql) no SQL Editor (antes disso o cronograma não aparece).
- **Projeto:** clique no card → todos os registros com filtro por tipo e busca, troca rápida de status, edição/exclusão, prazos e pendências, custos por categoria. Editar e excluir o projeto também.
- **Afazeres (no projeto):** checklist das tarefas do projeto no topo da coluna da direita (no celular, antes dos registros). Marque a caixa para concluir, desmarque para reabrir; clique no texto para editar. Escreva e aperte Enter para adicionar (o campo continua pronto para o próximo). No fim do texto, `15/12`, `dia 20`, `amanhã` ou `sexta` viram prazo; `!u`, `!i` e `!a` viram etiqueta (urgente, importante, aguardando). Colar uma lista (uma linha por item, aceita `-`, `•`, `1.`, `[ ]` e `[x]`) cria todos de uma vez. As tarefas lançadas pelo WhatsApp aparecem aqui também.
- **Anotação rápida (no projeto):** o campo 📝 acima dos registros grava uma nota com a data de hoje só com Enter, como um diário do projeto.
- **Formulário de registro:** dentro de um projeto ele já vem no projeto (**Trocar…** para mudar). O fornecedor sugere os já usados e, num lançamento novo, acerta a grafia (`prysmian` → `Prysmian`). **Salvar e lançar outro** abre o próximo no mesmo projeto, tipo, fornecedor e data. **Ctrl+Enter** salva (com Shift, salva e lança outro). Na edição, **Duplicar** (sem os anexos) e **Excluir**.
- **Dicas dos botões:** pare o mouse sobre um botão (ou chegue nele pelo Tab) e aparece uma janelinha dizendo o que ele faz. Para mudar um texto, edite o `data-dica` do botão em `docs/app.js` (ou em `docs/index.html`, para os botões fixos da página).
- **Tempo real:** o que o agente grava pelo WhatsApp aparece na HUD sozinho (indicador "● ao vivo").
- Os dados também podem ser editados direto no Supabase em **Table Editor**.

## Portal e teste local

- **Portal:** `docs/portal/` é a página de entrada que leva ao Elettra App (`app.elettraapp.com`), ao Elettra Projetos, à gestão dos usuários do app e ao [Gerador de Propostas Solturi](https://viniciusmorsch-eng.github.io/gerador-propostas-solturi/). No ar em https://viniciusmorsch-eng.github.io/agente-projetos/portal/.
- **Vendas e instalações:** `docs/portal/vendas.html` é a página do controle de vendas e instalações de estações de recarga (quantas foram vendidas, valor de cada venda, dados da estação e andamento da instalação). Não aparece mais como card no portal; abra pelo link direto https://viniciusmorsch-eng.github.io/agente-projetos/portal/vendas.html. Os dados ficam no mesmo Supabase do Elettra Projetos, nas tabelas `vendas_clientes`, `vendas_estacoes`, `vendas` e `vendas_instalacoes`, e só quem está logado lê ou grava (RLS). Funciona em qualquer computador, sem instalar nada; o login é o mesmo do Elettra Projetos. Para criar as tabelas, rode uma vez [`supabase/vendas.sql`](supabase/vendas.sql) no SQL Editor. Outros sistemas podem ler e gravar pela API REST do Supabase (`/rest/v1/vendas`, com o token de um usuário logado).
- **Propostas no controle interno:** a aba **Propostas** da página de vendas copia as propostas do [Gerador de Propostas Solturi](https://viniciusmorsch-eng.github.io/gerador-propostas-solturi/) (planilha Google, pelo mesmo link do Apps Script que o gerador usa) para a tabela `vendas_propostas` toda vez que a página abre ou em **Atualizar**. Mostra quantas propostas foram geradas, abertas, fechadas, perdidas e a conversão. **Fechar** gera um card de venda por estação da proposta (valor dividido entre elas, com instalação pendente opcional) e liga a venda ao número da proposta; **Perdida** e **Reabrir** mudam só a situação, que é guardada no Supabase (o gerador não muda). Para criar a tabela, rode uma vez [`supabase/propostas.sql`](supabase/propostas.sql) depois do `vendas.sql`.
- **Site da Elettra:** `docs/site/` é o site institucional (foco no Elettra App, Elettra como empresa de engenharia e software). No ar em https://viniciusmorsch-eng.github.io/agente-projetos/site/. Os botões de contato só aparecem depois de preencher `CONTATO` (e-mail e WhatsApp) no fim de `docs/site/index.html`.
- **Imagens do site:** `local\imagens\cena.html` monta a cena 3D (three.js) com os carros do catálogo `elettra-veiculos` e `local\imagens\gerar.ps1` gera as vistas em PNG com o Edge sem janela (`.\local\imagens\gerar.ps1 -Vistas dia,noite`). Converta para JPG antes de pôr em `docs/site/img/`. Os modelos de carro são CC BY 4.0: mantenha os créditos abaixo da galeria.
- **Servidor local** (para testar layout e funções antes de publicar): dê dois cliques em `local\iniciar.cmd`, ou rode no PowerShell, na pasta do projeto:

  ```powershell
  .\local\servidor.ps1
  ```

  Abre `http://localhost:8080/portal/` e serve a pasta `docs/` sem cache: salve o arquivo e aperte F5 para ver a mudança.
- **Modo demonstração (padrão):** a HUD local usa dados de exemplo guardados só no navegador, sem login e sem tocar no banco. Para apagar os dados de exemplo e voltar ao início, rode no console do navegador (F12) `localStorage.removeItem("hud_demo_v3")` e recarregue a página.
- **Banco real:** use `local\iniciar-real.cmd` (ou `.\local\servidor.ps1 -Real`). Pede login, e o que for criado ou apagado vale de verdade.
- Se a porta 8080 estiver ocupada, o servidor usa a próxima livre e mostra o endereço na janela. Para parar, use Ctrl+C.

## Custos

- Supabase, GitHub Pages: plano grátis atende uso pessoal.
- WhatsApp Cloud API: conversas iniciadas por você (respostas do bot dentro de 24 h) não são cobradas.
- Claude (modelo `claude-sonnet-5-5`): cobrado por uso na conta da Anthropic — algo como US$ 0,02 a 0,05 por mensagem. Acompanhe em console.anthropic.com → Usage e defina um teto em Settings → Limits.
- Para mais capacidade (pelo dobro do preço), troque `MODEL` para `claude-opus-5-5` no começo de `supabase/functions/whatsapp/index.ts`.

## Ajustes comuns

- **Mudar o comportamento do agente:** edite o texto `SYSTEM` no começo de `supabase/functions/whatsapp/index.ts`.
- **Novos tipos de registro:** adicione o tipo na `check` de `registros.tipo` no `schema.sql`, na lista `TIPOS` da função e no objeto `TIPOS` de `docs/app.js`.
- **Logs de erro do agente:** Supabase → Edge Functions → whatsapp → Logs.

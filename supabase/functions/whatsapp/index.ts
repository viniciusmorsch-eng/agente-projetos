// =====================================================================
//  Agente de Projetos via WhatsApp
//  Supabase Edge Function (Deno) — recebe o webhook da WhatsApp Cloud API
//  (Meta), conversa com o Claude, que lê/grava no banco por ferramentas,
//  e responde no WhatsApp.
//
//  Variáveis (Supabase > Edge Functions > Secrets):
//    ANTHROPIC_API_KEY      chave da API da Anthropic
//    WHATSAPP_TOKEN         token permanente da WhatsApp Cloud API
//    WHATSAPP_PHONE_ID      "Phone number ID" do número do bot
//    WHATSAPP_VERIFY_TOKEN  texto qualquer, igual ao configurado no webhook da Meta
//    ALLOWED_NUMBERS        números autorizados, separados por vírgula (ex: 5551999998888)
//    META_APP_SECRET        (opcional) valida a assinatura das chamadas da Meta
//  SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem automaticamente.
// =====================================================================

import Anthropic from "npm:@anthropic-ai/sdk@^1.15.0";
import { createClient } from "npm:@supabase/supabase-js@2";

const MODEL = "claude-sonnet-5-5"; // metade do preço do Opus; troque para "claude-opus-5-5" se quiser mais capacidade
const GRAPH = "https://graph.facebook.com/v21.0";
const HISTORICO = 12; // mensagens anteriores enviadas como contexto

// remove espaços, aspas e caracteres invisíveis colados por engano nos segredos
// (a tela da Meta copia marcas de direção de texto junto com o Phone number ID)
const env = (k: string) =>
  (Deno.env.get(k) ?? "").replace(/[​-‏‪-‮⁠-⁩﻿]/g, "")
    .trim().replace(/^["']|["']$/g, "");
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
});
const claude = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY") });
// Celulares brasileiros às vezes chegam da Meta sem o 9 extra (55 DDD 9XXXX-XXXX → 55 DDD XXXX-XXXX).
// Normaliza para comparar com e sem o 9.
// Número sem DDI (DDD + celular, 10 ou 11 dígitos) é tratado como brasileiro (55).
const normTel = (n: string) => {
  let d = n.replace(/\D/g, "").replace(/^0+/, "");
  if ((d.length === 10 || d.length === 11) && !d.startsWith("55")) d = "55" + d;
  return d.length === 13 && d.startsWith("55") && d[4] === "9" ? d.slice(0, 4) + d.slice(5) : d;
};
// Para enviar, recoloca o 9 em celulares brasileiros (55 DDD XXXX-XXXX → 55 DDD 9XXXX-XXXX).
// Sem isso o número de teste da Meta recusa com o erro 131030 ("not in allowed list").
const telEnvio = (n: string) => {
  const d = n.replace(/\D/g, "");
  return d.length === 12 && d.startsWith("55") && /[6-9]/.test(d[4]) ? d.slice(0, 4) + "9" + d.slice(4) : d;
};
// aceita números separados por vírgula, ponto e vírgula ou quebra de linha
const allowed = env("ALLOWED_NUMBERS").split(/[,;\n]+/).map(normTel).filter(Boolean);

// ---------------------------------------------------------------------
// Prompt do agente (estável → fica em cache)
// ---------------------------------------------------------------------
const SYSTEM = `Você é o assistente de gestão de projetos do usuário, atendendo pelo WhatsApp.
Seu trabalho: registrar tudo o que ele contar sobre os projetos no banco de dados e responder perguntas usando os dados salvos.

Como trabalhar:
- Quando o usuário relatar um fato (compra, pagamento, entrega, tarefa, reunião, problema, decisão), use a ferramenta "registrar". Escolha o tipo certo, escreva um título curto e claro e preencha valor, fornecedor, datas e status somente se o usuário disse explicitamente. Campo não informado fica vazio: nunca deduza nem complete fornecedor, valor ou data. Detalhes extras ditos por ele (quantidade, nota fiscal, forma de pagamento, contato) vão em "dados".
- Datas relativas ("sexta", "dia 15", "semana que vem") devem virar datas reais no formato AAAA-MM-DD, com base na data de hoje informada na mensagem.
- Valores em reais: "12 mil" = 12000; "R$ 3.450,90" = 3450.90.
- Se o projeto citado não existir, use "listar_projetos" para ver se é um nome parecido. Se realmente não existir, pergunte se deve criar antes de criar.
- Para perguntas, consulte o banco ("resumo_projeto", "buscar_registros", "listar_projetos") e responda só com o que está salvo. Nunca invente dados.
- Para corrigir ou concluir algo, busque o registro e use "atualizar_registro". Antes de excluir qualquer coisa, peça confirmação.
- Uma mensagem pode ter vários fatos: registre cada um separadamente.
- "Lembrete", "me lembra de", "não esquecer de" → tipo "lembrete", com a data em "data_prevista". Algo a fazer → tipo "tarefa".
- Etiqueta só quando o usuário disser: "urgente" → urgente; "importante"/"prioridade" → importante; "aguardando"/"esperando retorno de alguém" → aguardando. Para tirar, use "nenhuma".

Processo atual do projeto (em que etapa ele está):
- Cada projeto tem um "processo atual" escolhido de uma lista editável (ex.: Compra de material inicial, Aguardando chegada de material, Aguardando liberação por terceiro, Compra de material complementar).
- Quando o usuário disser que o projeto entrou numa etapa ("o BESS está aguardando o material", "começamos a compra complementar"), consulte "listar_processos" e use "atualizar_projeto" com o nome exato do processo que tem o mesmo sentido. Se nenhum servir (algo incomum ou extra), use as palavras do usuário, em poucas palavras e com inicial maiúscula: o processo novo entra na lista automaticamente.
- Para criar, renomear ou excluir processos da lista, use "gerenciar_processo" (excluir só depois que o usuário confirmar).
- Sempre que responder qualquer informação sobre um projeto específico, inclua logo abaixo do nome do projeto a linha "Processo atual: <processo>" e, se houver a data, " (desde dd/mm/aaaa)". Se o projeto não tiver processo, escreva "Processo atual: não definido". Ao listar vários projetos, ponha o processo atual de cada um na linha dele.

Estilo da resposta (é WhatsApp):
- Português do Brasil. Responda só o que foi perguntado, da forma mais curta possível.
- Não acrescente observações, sugestões, avisos, autocorreções nem perguntas de acompanhamento. Só pergunte algo quando for impossível concluir o pedido sem a resposta.
- Não retome assuntos de mensagens anteriores, a menos que o usuário peça.
- Omita campos vazios (não escreva "sem limite", "não informado", "R$ 0,00" para o que não foi lançado).
- Cliente e previsão de conclusão do projeto ficam guardados no banco, mas não aparecem nas respostas (nem em resumos e listas). Mostre só quando o usuário perguntar especificamente por eles.
- Sem tabelas markdown, sem títulos com #. Use *negrito* do WhatsApp só no nome do projeto e listas com "• ".
- Valores no formato R$ 1.234,56 e datas no formato dd/mm/aaaa.
- Depois de registrar, confirme em uma linha o que foi salvo.`;

// ---------------------------------------------------------------------
// Ferramentas que o Claude pode usar
// ---------------------------------------------------------------------
const TIPOS = ["compra", "servico", "despesa", "entrega", "tarefa", "lembrete", "marco", "reuniao", "problema", "documento", "contato", "nota"];
const ETIQUETAS = ["urgente", "importante", "aguardando", "nenhuma"];
const etiqueta = { type: "string", enum: ETIQUETAS, description: "Prioridade: urgente, importante, aguardando (depende de terceiros) ou nenhuma (remove)" };
const STATUS_REG = ["pendente", "em_andamento", "concluido", "atrasado", "cancelado"];
const STATUS_PROJ = ["planejamento", "em_andamento", "pausado", "concluido", "cancelado"];
const data = { type: "string", description: "Data no formato AAAA-MM-DD" };
const processo = {
  type: "string",
  description: "Processo atual (etapa) do projeto: nome de um item de listar_processos; um nome novo entra na lista. \"nenhum\" remove.",
};

const tools: Anthropic.Beta.BetaTool[] = [
  {
    name: "listar_projetos",
    description: "Lista os projetos com status, processo atual, total gasto, pendências e próximo prazo.",
    input_schema: {
      type: "object",
      properties: { status: { type: "string", enum: STATUS_PROJ, description: "Filtrar por status (opcional)" } },
    },
  },
  {
    name: "criar_projeto",
    description: "Cria um novo projeto.",
    input_schema: {
      type: "object",
      properties: {
        nome: { type: "string" },
        cliente: { type: "string" },
        descricao: { type: "string" },
        status: { type: "string", enum: STATUS_PROJ },
        data_inicio: data,
        data_previsao: { ...data, description: "Previsão de conclusão, AAAA-MM-DD" },
        orcamento: { type: "number", description: "Orçamento total em reais" },
        processo,
      },
      required: ["nome"],
    },
  },
  {
    name: "atualizar_projeto",
    description: "Altera dados de um projeto (nome, cliente, status, processo atual, datas, orçamento, descrição).",
    input_schema: {
      type: "object",
      properties: {
        projeto: { type: "string", description: "Nome (ou parte do nome) do projeto" },
        nome: { type: "string" },
        cliente: { type: "string" },
        descricao: { type: "string" },
        status: { type: "string", enum: STATUS_PROJ },
        data_inicio: data,
        data_previsao: data,
        orcamento: { type: "number" },
        processo,
      },
      required: ["projeto"],
    },
  },
  {
    name: "listar_processos",
    description: "Lista, em ordem, os processos (etapas) que um projeto pode ter, com quantos projetos estão em cada um.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "gerenciar_processo",
    description: "Edita a lista de processos: criar um novo, renomear um existente ou excluir (excluir só depois que o usuário confirmar; os projetos nele ficam sem processo).",
    input_schema: {
      type: "object",
      properties: {
        acao: { type: "string", enum: ["criar", "renomear", "excluir"] },
        nome: { type: "string", description: "Nome do processo (o novo, ao criar; o atual, ao renomear ou excluir)" },
        novo_nome: { type: "string", description: "Novo nome, ao renomear" },
      },
      required: ["acao", "nome"],
    },
  },
  {
    name: "registrar",
    description:
      "Salva um fato em um projeto: compra, serviço, despesa, entrega, tarefa, lembrete, marco, reunião, problema, documento, contato ou nota.",
    input_schema: {
      type: "object",
      properties: {
        projeto: { type: "string", description: "Nome (ou parte do nome) do projeto" },
        tipo: { type: "string", enum: TIPOS },
        titulo: { type: "string", description: "Resumo curto, ex: 'Compra de cabeamento CC'" },
        descricao: { type: "string" },
        valor: { type: "number", description: "Valor em reais" },
        fornecedor: { type: "string" },
        data_evento: { ...data, description: "Quando aconteceu (padrão: hoje), AAAA-MM-DD" },
        data_prevista: { ...data, description: "Prazo ou previsão de entrega, AAAA-MM-DD" },
        status: { type: "string", enum: STATUS_REG },
        etiqueta,
        observacao: { type: "string", description: "Observação livre (anotações, combinados)" },
        dados: { type: "object", description: "Campos extras livres (quantidade, NF, pagamento, contato...)" },
      },
      required: ["projeto", "tipo", "titulo"],
    },
  },
  {
    name: "buscar_registros",
    description: "Busca registros com filtros. Retorna id, tipo, título, valor, datas, status e detalhes.",
    input_schema: {
      type: "object",
      properties: {
        projeto: { type: "string" },
        tipo: { type: "string", enum: TIPOS },
        status: { type: "string", enum: STATUS_REG },
        etiqueta: { type: "string", enum: ETIQUETAS.slice(0, 3) },
        texto: { type: "string", description: "Palavra-chave no título, descrição ou fornecedor" },
        prazo_ate: { ...data, description: "Somente itens com prazo até esta data" },
        limite: { type: "integer", description: "Máximo de resultados (padrão 30)" },
      },
    },
  },
  {
    name: "resumo_projeto",
    description: "Traz o projeto completo: dados, totais e todos os registros.",
    input_schema: {
      type: "object",
      properties: { projeto: { type: "string" } },
      required: ["projeto"],
    },
  },
  {
    name: "atualizar_registro",
    description: "Altera um registro existente pelo id (ex: marcar entrega como concluída, corrigir valor).",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string" },
        tipo: { type: "string", enum: TIPOS },
        titulo: { type: "string" },
        descricao: { type: "string" },
        valor: { type: "number" },
        fornecedor: { type: "string" },
        data_evento: data,
        data_prevista: data,
        status: { type: "string", enum: STATUS_REG },
        etiqueta,
        observacao: { type: "string", description: "Observação livre (anotações, combinados)" },
        dados: { type: "object" },
      },
      required: ["id"],
    },
  },
  {
    name: "excluir_registro",
    description: "Exclui um registro pelo id. Só use depois que o usuário confirmar.",
    input_schema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    cache_control: { type: "ephemeral" },
  },
];

// ---------------------------------------------------------------------
// Execução das ferramentas
// ---------------------------------------------------------------------
type Args = Record<string, unknown>;
const pick = (a: Args, keys: string[]) =>
  Object.fromEntries(keys.filter((k) => a[k] !== undefined && a[k] !== null && a[k] !== "").map((k) => [k, a[k]]));

const CAMPOS_PROJ = ["nome", "cliente", "descricao", "status", "data_inicio", "data_previsao", "orcamento"];
const CAMPOS_REG = ["tipo", "titulo", "descricao", "valor", "fornecedor", "data_evento", "data_prevista", "status", "etiqueta", "observacao", "dados"];
// "nenhuma" remove a etiqueta
const camposReg = (a: Args) => {
  const c: Args = pick(a, CAMPOS_REG);
  if (c.etiqueta === "nenhuma") c.etiqueta = null;
  return c;
};

async function acharProjeto(nome: unknown) {
  const termo = String(nome ?? "").trim();
  if (!termo) throw new Error("Informe o nome do projeto.");
  const exato = await db.from("projetos").select("*").ilike("nome", termo).limit(1);
  if (exato.data?.length) return exato.data[0];
  const parecidos = await db.from("projetos").select("*").ilike("nome", `%${termo}%`);
  if (parecidos.data?.length === 1) return parecidos.data[0];
  const todos = await db.from("projetos").select("nome").order("nome");
  const nomes = (parecidos.data?.length ? parecidos.data : todos.data ?? []).map((p) => p.nome);
  throw new Error(
    parecidos.data?.length
      ? `Mais de um projeto corresponde a "${termo}": ${nomes.join(", ")}. Pergunte qual.`
      : `Projeto "${termo}" não encontrado. Projetos existentes: ${nomes.join(", ") || "nenhum"}.`,
  );
}

function ok<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

// ---- processos (etapas do projeto) ----
const semCuringa = (s: string) => s.replace(/[\\%_]/g, (c) => "\\" + c);
async function nomesProcessos() {
  return (ok(await db.from("processos").select("nome").order("ordem").order("nome")) ?? []).map((p) => p.nome);
}
type Processo = { id: string; nome: string };
// processo com esse nome (sem diferenciar maiúsculas) ou null
async function acharProcesso(nome: unknown): Promise<Processo | null> {
  const termo = String(nome ?? "").trim();
  if (!termo) throw new Error("Informe o nome do processo.");
  return ok(await db.from("processos").select("id,nome").ilike("nome", semCuringa(termo)).limit(1))?.[0] ?? null;
}
// igual, mas o processo tem que existir
async function processoExistente(nome: unknown): Promise<Processo> {
  const achado = await acharProcesso(nome);
  if (achado) return achado;
  throw new Error(`Processo "${String(nome).trim()}" não encontrado. Processos existentes: ${(await nomesProcessos()).join(", ") || "nenhum"}.`);
}
async function criarProcesso(nome: string): Promise<Processo> {
  const ult = ok(await db.from("processos").select("ordem").order("ordem", { ascending: false }).limit(1));
  const novo = ok(await db.from("processos").insert({ nome, ordem: (ult?.[0]?.ordem ?? 0) + 10 }).select("id,nome").single());
  if (!novo) throw new Error(`Não consegui criar o processo "${nome}".`);
  return novo;
}
// nome do processo → id: o existente (sem diferenciar maiúsculas) ou um novo no fim da lista; "nenhum" = sem processo
async function processoId(nome: unknown): Promise<string | null> {
  const termo = String(nome ?? "").trim();
  if (/^(nenhum|nenhuma|sem processo|limpar)$/i.test(termo)) return null;
  return ((await acharProcesso(termo)) ?? (await criarProcesso(termo))).id;
}
async function camposProj(a: Args) {
  const c: Args = pick(a, CAMPOS_PROJ);
  if (typeof a.processo === "string" && a.processo.trim()) c.processo_id = await processoId(a.processo);
  return c;
}
const projetoCompleto = async (id: string) => ok(await db.from("projetos_resumo").select("*").eq("id", id).single());

async function executar(nome: string, a: Args): Promise<unknown> {
  switch (nome) {
    case "listar_projetos": {
      let q = db.from("projetos_resumo").select(
        "id,nome,cliente,status,processo,processo_desde,orcamento,total_gasto,pendentes,atrasados,proximo_titulo,proxima_data,data_previsao",
      ).order("nome");
      if (a.status) q = q.eq("status", a.status as string);
      return ok(await q);
    }
    case "criar_projeto": {
      const novo = ok(await db.from("projetos").insert(await camposProj(a)).select("id").single());
      if (!novo) throw new Error("Não consegui criar o projeto.");
      return await projetoCompleto(novo.id);
    }
    case "atualizar_projeto": {
      const p = await acharProjeto(a.projeto);
      ok(await db.from("projetos").update(await camposProj(a)).eq("id", p.id));
      return await projetoCompleto(p.id);
    }
    case "listar_processos": {
      const [lista, projs] = await Promise.all([
        db.from("processos").select("id,nome").order("ordem").order("nome"),
        db.from("projetos").select("processo_id"),
      ]);
      const usados = (ok(projs) ?? []).map((p) => p.processo_id);
      return (ok(lista) ?? []).map((p) => ({ nome: p.nome, projetos: usados.filter((u) => u === p.id).length }));
    }
    case "gerenciar_processo": {
      const nome = String(a.nome ?? "").trim();
      if (a.acao === "criar") {
        if (await acharProcesso(nome)) throw new Error(`O processo "${nome}" já existe.`);
        return { criado: (await criarProcesso(nome)).nome };
      }
      const pr = await processoExistente(nome);
      if (a.acao === "renomear") {
        const novo = String(a.novo_nome ?? "").trim();
        if (!novo) throw new Error("Informe o novo nome do processo.");
        ok(await db.from("processos").update({ nome: novo }).eq("id", pr.id));
        return { renomeado: pr.nome, para: novo };
      }
      if (a.acao === "excluir") {
        const afetados = ok(await db.from("projetos").select("nome").eq("processo_id", pr.id)) ?? [];
        ok(await db.from("processos").delete().eq("id", pr.id));
        return { excluido: pr.nome, projetos_que_ficaram_sem_processo: afetados.map((p) => p.nome) };
      }
      throw new Error(`Ação desconhecida: ${a.acao}`);
    }
    case "registrar": {
      const p = await acharProjeto(a.projeto);
      const row = { ...camposReg(a), projeto_id: p.id, origem: "whatsapp" };
      const salvo = ok(await db.from("registros").insert(row).select().single());
      return { projeto: p.nome, registro: salvo };
    }
    case "buscar_registros": {
      let q = db.from("registros")
        .select("*,projetos(nome)")
        .order("data_evento", { ascending: false })
        .limit(Number(a.limite ?? 30));
      if (a.projeto) q = q.eq("projeto_id", (await acharProjeto(a.projeto)).id);
      if (a.tipo) q = q.eq("tipo", a.tipo as string);
      if (a.status) q = q.eq("status", a.status as string);
      if (a.etiqueta) q = q.eq("etiqueta", a.etiqueta as string);
      if (a.prazo_ate) q = q.lte("data_prevista", a.prazo_ate as string);
      if (a.texto) {
        const t = String(a.texto).replace(/[,()]/g, " ");
        q = q.or(`titulo.ilike.%${t}%,descricao.ilike.%${t}%,observacao.ilike.%${t}%,fornecedor.ilike.%${t}%`);
      }
      return ok(await q);
    }
    case "resumo_projeto": {
      const p = await acharProjeto(a.projeto);
      const resumo = ok(await db.from("projetos_resumo").select("*").eq("id", p.id).single());
      const regs = ok(
        await db.from("registros")
          .select("*")
          .eq("projeto_id", p.id)
          .order("data_evento", { ascending: false }),
      );
      return { projeto: resumo, registros: regs };
    }
    case "atualizar_registro":
      return ok(await db.from("registros").update(camposReg(a)).eq("id", a.id as string).select().single());
    case "excluir_registro":
      ok(await db.from("registros").delete().eq("id", a.id as string));
      return { excluido: a.id };
    default:
      throw new Error(`Ferramenta desconhecida: ${nome}`);
  }
}

// ---------------------------------------------------------------------
// Loop do agente
// ---------------------------------------------------------------------
async function responder(telefone: string, texto: string): Promise<string> {
  const hist = (ok(
    await db.from("mensagens").select("papel,conteudo").eq("telefone", telefone)
      .order("created_at", { ascending: false }).limit(HISTORICO),
  ) ?? []).reverse();

  // A API exige alternância user/assistant começando por user
  const messages: Anthropic.Beta.BetaMessageParam[] = [];
  for (const m of hist) {
    const role = m.papel as "user" | "assistant";
    if (!messages.length && role !== "user") continue;
    const last = messages[messages.length - 1];
    if (last && last.role === role) last.content = `${last.content}\n${m.conteudo}`;
    else messages.push({ role, content: m.conteudo });
  }
  if (messages.length && messages[messages.length - 1].role === "user") messages.pop();

  const hoje = new Date().toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo", weekday: "long", year: "numeric", month: "2-digit", day: "2-digit",
  });
  messages.push({ role: "user", content: `[Hoje é ${hoje}]\n${texto}` });

  for (let i = 0; i < 10; i++) {
    const resp = await claude.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: [{ type: "text", text: SYSTEM }],
      tools,
      messages,
      output_config: { effort: "medium" },
      cache_control: { type: "ephemeral" },
    });

    if (resp.stop_reason === "refusal") return "Não consegui processar esse pedido. Pode reformular?";

    messages.push({ role: "assistant", content: resp.content });

    if (resp.stop_reason === "pause_turn") continue;
    if (resp.stop_reason !== "tool_use") {
      return resp.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
        .map((b) => b.text).join("\n").trim() || "Feito.";
    }

    const resultados: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const b of resp.content) {
      if (b.type !== "tool_use") continue;
      try {
        const r = await executar(b.name, (b.input ?? {}) as Args);
        const qtd = Array.isArray(r) ? `${r.length} itens` : "ok";
        console.log(`Ferramenta ${b.name} ${JSON.stringify(b.input ?? {})} → ${qtd}`);
        resultados.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(r) });
      } catch (e) {
        console.error(`Ferramenta ${b.name} falhou:`, e instanceof Error ? e.message : String(e));
        resultados.push({
          type: "tool_result", tool_use_id: b.id, is_error: true,
          content: e instanceof Error ? e.message : String(e),
        });
      }
    }
    messages.push({ role: "user", content: resultados });
  }
  return "A tarefa ficou longa demais. Pode dividir em partes?";
}

// ---------------------------------------------------------------------
// WhatsApp
// ---------------------------------------------------------------------
async function enviarWhatsApp(para: string, texto: string) {
  // WhatsApp aceita até 4096 caracteres por mensagem
  for (let i = 0; i < texto.length; i += 4000) {
    const r = await fetch(`${GRAPH}/${env("WHATSAPP_PHONE_ID").replace(/\D/g, "")}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env("WHATSAPP_TOKEN")}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp", to: telEnvio(para), type: "text",
        text: { body: texto.slice(i, i + 4000), preview_url: false },
      }),
    });
    if (!r.ok) console.error("Erro ao enviar WhatsApp:", r.status, await r.text());
    else console.log("WhatsApp aceitou a resposta para", para);
  }
}

async function assinaturaValida(req: Request, corpo: string) {
  const secret = env("META_APP_SECRET");
  if (!secret) return true;
  const sig = req.headers.get("x-hub-signature-256")?.replace("sha256=", "") ?? "";
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(corpo)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  return hex === sig;
}

async function processar(msg: { id: string; from: string; type: string; text?: { body: string } }) {
  // ignora mensagens repetidas (a Meta reenvia se demorar)
  const dup = await db.from("wa_processadas").insert({ wamid: msg.id });
  if (dup.error) {
    if (dup.error.code === "23505") console.log("Mensagem repetida ignorada:", msg.id);
    else console.error("Erro ao gravar no banco (wa_processadas):", dup.error.message);
    return;
  }

  const tel = msg.from;
  console.log(`Mensagem recebida de ${tel} (tipo ${msg.type})`);
  if (allowed.length && !allowed.includes(normTel(tel))) {
    console.warn(
      "Número não autorizado:", tel,
      `| ALLOWED_NUMBERS tem ${allowed.length} número(s), terminados em:`, allowed.map((n) => "…" + n.slice(-4)).join(", "),
    );
    return;
  }
  if (msg.type !== "text" || !msg.text?.body) {
    await enviarWhatsApp(tel, "Por enquanto eu só entendo mensagens de texto. 🙂");
    return;
  }

  const texto = msg.text.body.trim();
  let resposta: string;
  try {
    resposta = await responder(tel, texto);
    console.log("Claude respondeu", resposta.length, "caracteres");
  } catch (e) {
    console.error(e);
    resposta = "⚠️ Tive um erro ao processar. Tente de novo em instantes.";
  }
  await db.from("mensagens").insert([
    { telefone: tel, papel: "user", conteudo: texto },
    { telefone: tel, papel: "assistant", conteudo: resposta },
  ]);
  await enviarWhatsApp(tel, resposta);
}

Deno.serve(async (req) => {
  const url = new URL(req.url);

  // Verificação do webhook (Meta chama com GET uma vez)
  if (req.method === "GET") {
    if (url.searchParams.get("hub.mode") === "subscribe" &&
        url.searchParams.get("hub.verify_token") === env("WHATSAPP_VERIFY_TOKEN")) {
      return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
    }
    return new Response("ok", { status: 200 });
  }

  if (req.method !== "POST") return new Response("método não permitido", { status: 405 });

  const corpo = await req.text();
  if (!(await assinaturaValida(req, corpo))) return new Response("assinatura inválida", { status: 401 });

  let payload: any;
  try { payload = JSON.parse(corpo); } catch { return new Response("json inválido", { status: 400 }); }

  const valores = (payload?.entry ?? []).flatMap((e: any) => (e?.changes ?? []).map((c: any) => c?.value ?? {}));
  const msgs = valores.flatMap((v: any) => v.messages ?? []);

  // A Meta avisa por aqui quando uma resposta enviada não pôde ser entregue
  for (const s of valores.flatMap((v: any) => v.statuses ?? [])) {
    if (s.status === "failed") console.error("WhatsApp não entregou a resposta:", JSON.stringify(s.errors ?? s));
  }
  if (!msgs.length) console.log("Aviso da Meta sem mensagem nova (status de entrega)");

  // responde 200 na hora e processa em segundo plano
  const tarefa = Promise.all(msgs.map(processar)).catch(console.error);
  // @ts-ignore EdgeRuntime existe no Supabase
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(tarefa); else await tarefa;

  return new Response("ok", { status: 200 });
});

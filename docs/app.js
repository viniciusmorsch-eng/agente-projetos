/* =====================================================================
   HUD de Projetos — painel de gestão
   Lê e altera os mesmos dados que o agente do WhatsApp grava no Supabase.
   Sem configuração (config.js vazio) roda em modo demonstração (localStorage).
   ===================================================================== */
(() => {
  "use strict";

  // ------------------------------------------------------------------
  // Constantes
  // ------------------------------------------------------------------
  const STATUS_PROJ = {
    em_andamento: "Em andamento", planejamento: "Planejamento", pausado: "Pausado",
    concluido: "Concluído", cancelado: "Cancelado",
  };
  const STATUS_REG = {
    pendente: "Pendente", em_andamento: "Em andamento", concluido: "Concluído",
    atrasado: "Atrasado", cancelado: "Cancelado",
  };
  const TIPOS = {
    compra: ["Compra", "🛒"], servico: ["Serviço", "🛠"], despesa: ["Despesa", "💸"],
    entrega: ["Entrega", "📦"], tarefa: ["Tarefa", "✔"], lembrete: ["Lembrete", "🔔"], marco: ["Marco", "🚩"],
    reuniao: ["Reunião", "👥"], problema: ["Problema", "⚠"], documento: ["Documento", "📄"],
    contato: ["Contato", "☎"], nota: ["Nota", "📝"],
  };
  const TIPOS_CUSTO = ["compra", "servico", "despesa"];
  const ABERTOS = ["pendente", "em_andamento", "atrasado"];
  // Etiquetas de prioridade (vazio = normal)
  const ETIQUETAS = { urgente: "Urgente", importante: "Importante", aguardando: "Aguardando" };
  const etq = (k) => (ETIQUETAS[k] ? `<span class="etq e-${k}">${ETIQUETAS[k]}</span>` : "");

  // ------------------------------------------------------------------
  // Utilidades
  // ------------------------------------------------------------------
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
  const moeda = (v) => (v == null || v === "" ? "—" : brl.format(Number(v)));
  const moedaCurta = (v) => {
    const n = Number(v || 0);
    if (Math.abs(n) >= 1e6) return "R$ " + (n / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mi";
    if (Math.abs(n) >= 1e4) return "R$ " + (n / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " mil";
    return brl.format(n);
  };
  const hojeISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const parseData = (iso) => { if (!iso) return null; const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
  const fmtData = (iso) => { const d = parseData(iso); return d ? d.toLocaleDateString("pt-BR") : "—"; };
  const fmtDataCurta = (iso) => { const d = parseData(iso); return d ? d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) : "—"; };
  const diasAte = (iso) => { const d = parseData(iso); if (!d) return null; return Math.round((d - parseData(hojeISO())) / 864e5); };
  const emDias = (iso) => {
    const n = diasAte(iso);
    if (n == null) return "";
    if (n === 0) return "hoje";
    if (n === 1) return "amanhã";
    if (n === -1) return "ontem";
    return n > 0 ? `em ${n} dias` : `há ${-n} dias`;
  };
  const relativo = (ts) => {
    if (!ts) return "—";
    const s = (Date.now() - new Date(ts).getTime()) / 1000;
    if (s < 60) return "agora";
    if (s < 3600) return `há ${Math.floor(s / 60)} min`;
    if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
    return `há ${Math.floor(s / 86400)} d`;
  };
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
  const toast = (msg) => {
    const t = $("#toast"); t.textContent = msg; t.classList.add("on");
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("on"), 2400);
  };
  const atrasado = (r) => r.status !== "concluido" && r.status !== "cancelado" &&
    (r.status === "atrasado" || (r.data_prevista && diasAte(r.data_prevista) < 0));

  // ------------------------------------------------------------------
  // Camada de dados (Supabase ou demonstração)
  // ------------------------------------------------------------------
  const CFG = window.HUD_CONFIG || {};
  const DEMO = !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY;
  const sb = DEMO ? null : window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);

  const demo = {
    chave: "hud_demo_v3",
    ler() {
      const raw = localStorage.getItem(this.chave);
      if (raw) return JSON.parse(raw);
      const s = semente(); localStorage.setItem(this.chave, JSON.stringify(s)); return s;
    },
    gravar(d) { localStorage.setItem(this.chave, JSON.stringify(d)); },
  };

  function semente() {
    const h = parseData(hojeISO());
    const d = (n) => { const x = new Date(h); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
    const agora = new Date().toISOString();
    const p1 = uid(), p2 = uid(), p3 = uid();
    const r = (projeto_id, o) => ({ id: uid(), projeto_id, tipo: "nota", descricao: null, valor: null, fornecedor: null, data_evento: d(0), data_prevista: null, status: "pendente", dados: {}, origem: "whatsapp", created_at: agora, updated_at: agora, ...o });
    return {
      projetos: [
        { id: p1, nome: "BESS Solturi", cliente: "Solturi Energia", descricao: "Sistema de armazenamento em baterias (BESS) 500 kWh / 250 kW com integração à usina FV existente.", status: "em_andamento", data_inicio: d(-40), data_previsao: d(55), orcamento: 1850000, created_at: agora, updated_at: agora },
        { id: p2, nome: "Usina FV Fazenda Boa Vista", cliente: "Agro Boa Vista", descricao: "Usina solar de solo 1,2 MWp.", status: "planejamento", data_inicio: d(10), data_previsao: d(120), orcamento: 4200000, created_at: agora, updated_at: agora },
        { id: p3, nome: "Retrofit SE Galpão Norte", cliente: "LogNorte", descricao: "Substituição de painéis e proteção da subestação.", status: "pausado", data_inicio: d(-90), data_previsao: d(-5), orcamento: 320000, created_at: agora, updated_at: agora },
      ],
      registros: [
        r(p1, { tipo: "compra", titulo: "Compra de cabeamento CC e CA", valor: 48750, fornecedor: "Prysmian", data_evento: d(-3), data_prevista: d(9), status: "pendente", dados: { "cabo CC": "6 mm² · 2.000 m", "cabo CA": "95 mm² · 400 m", NF: "pendente" } }),
        r(p1, { tipo: "compra", titulo: "Containers de baterias LFP", valor: 1120000, fornecedor: "BYD", data_evento: d(-25), data_prevista: d(21), status: "em_andamento", dados: { quantidade: "2 containers" } }),
        r(p1, { tipo: "compra", titulo: "PCS 250 kW", valor: 285000, fornecedor: "Sungrow", data_evento: d(-20), data_prevista: d(-2), status: "atrasado" }),
        r(p1, { tipo: "servico", titulo: "Base civil e eletrocalhas", valor: 96000, fornecedor: "Construtora Delta", data_evento: d(-12), data_prevista: d(4), status: "em_andamento" }),
        r(p1, { tipo: "tarefa", titulo: "Aprovar projeto executivo na concessionária", data_evento: d(-30), status: "concluido" }),
        r(p1, { tipo: "tarefa", titulo: "Emitir ART de execução", data_evento: d(-8), data_prevista: d(2), status: "pendente", etiqueta: "urgente" }),
        r(p1, { tipo: "lembrete", titulo: "Cobrar NF do cabeamento da Prysmian", data_evento: d(-1), data_prevista: d(1), status: "pendente", etiqueta: "aguardando", observacao: "Comercial prometeu enviar até sexta.", origem: "hud" }),
        r(p1, { tipo: "lembrete", titulo: "Confirmar janela de desligamento com o cliente", data_evento: d(0), data_prevista: d(6), status: "pendente", etiqueta: "importante", origem: "hud" }),
        r(p1, { tipo: "tarefa", titulo: "Comissionamento e testes", data_evento: d(-1), data_prevista: d(48), status: "pendente" }),
        r(p1, { tipo: "reuniao", titulo: "Kick-off com cliente", descricao: "Definido cronograma macro e responsáveis.", data_evento: d(-38), status: "concluido", origem: "hud" }),
        r(p1, { tipo: "marco", titulo: "Energização do sistema", data_evento: d(0), data_prevista: d(50), status: "pendente" }),
        r(p2, { tipo: "tarefa", titulo: "Levantamento topográfico", data_evento: d(-2), data_prevista: d(12), status: "pendente" }),
        r(p2, { tipo: "documento", titulo: "Parecer de acesso solicitado", data_evento: d(-6), data_prevista: d(30), status: "em_andamento" }),
        r(p2, { tipo: "compra", titulo: "Sinal módulos 580 Wp", valor: 210000, fornecedor: "Jinko", data_evento: d(-1), data_prevista: d(60), status: "pendente" }),
        r(p3, { tipo: "problema", titulo: "Disjuntor geral fora de especificação", descricao: "Aguardando posição do fabricante.", data_evento: d(-15), status: "atrasado" }),
        r(p3, { tipo: "compra", titulo: "Painéis QGBT", valor: 138500, fornecedor: "WEG", data_evento: d(-60), data_prevista: d(-20), status: "concluido" }),
        r(p3, { tipo: "tarefa", titulo: "Termografia pós-retrofit", data_evento: d(-10), data_prevista: d(-3), status: "pendente" }),
      ],
    };
  }

  const api = {
    async carregar() {
      if (DEMO) return demo.ler();
      const [p, r] = await Promise.all([
        sb.from("projetos").select("*").order("nome"),
        sb.from("registros").select("*").order("data_evento", { ascending: false }).limit(10000),
      ]);
      if (p.error) throw p.error; if (r.error) throw r.error;
      return { projetos: p.data, registros: r.data };
    },
    async salvar(tabela, obj) {
      if (DEMO) {
        const d = demo.ler(); const lista = d[tabela]; const agora = new Date().toISOString();
        if (obj.id) { const i = lista.findIndex((x) => x.id === obj.id); lista[i] = { ...lista[i], ...obj, updated_at: agora }; }
        else lista.push({ ...obj, id: uid(), created_at: agora, updated_at: agora });
        demo.gravar(d); return;
      }
      const { id, created_at, updated_at, ...campos } = obj;
      const q = id ? sb.from(tabela).update(campos).eq("id", id) : sb.from(tabela).insert(campos);
      const { error } = await q; if (error) throw error;
    },
    async excluir(tabela, id) {
      if (DEMO) {
        const d = demo.ler(); d[tabela] = d[tabela].filter((x) => x.id !== id);
        if (tabela === "projetos") d.registros = d.registros.filter((x) => x.projeto_id !== id);
        demo.gravar(d); return;
      }
      const { error } = await sb.from(tabela).delete().eq("id", id); if (error) throw error;
    },
  };

  // ------------------------------------------------------------------
  // Estado
  // ------------------------------------------------------------------
  const estado = {
    projetos: [], registros: [], filtroStatus: "ativos", busca: "", filtroTipo: "todos", buscaReg: "",
    filtroPend: "abertos", verTodasPend: false, ultimoProjeto: null,
  };

  function resumo(p) {
    const regs = estado.registros.filter((r) => r.projeto_id === p.id);
    const custo = regs.filter((r) => TIPOS_CUSTO.includes(r.tipo) && r.status !== "cancelado").reduce((s, r) => s + Number(r.valor || 0), 0);
    const tarefas = regs.filter((r) => r.tipo === "tarefa");
    const proximos = regs.filter((r) => ABERTOS.includes(r.status) && r.data_prevista && diasAte(r.data_prevista) >= 0)
      .sort((a, b) => a.data_prevista.localeCompare(b.data_prevista));
    const ult = regs.reduce((m, r) => Math.max(m, new Date(r.updated_at || r.created_at).getTime()), new Date(p.updated_at || p.created_at).getTime());
    return {
      regs, custo, tarefas: tarefas.length, tarefasOk: tarefas.filter((t) => t.status === "concluido").length,
      pendentes: regs.filter((r) => ABERTOS.includes(r.status)).length,
      atrasados: regs.filter(atrasado).length, proximo: proximos[0], proximos, ultima: ult,
    };
  }

  async function recarregar() {
    const d = await api.carregar();
    estado.projetos = d.projetos; estado.registros = d.registros;
    rotear();
  }

  // ------------------------------------------------------------------
  // Telas
  // ------------------------------------------------------------------
  const app = $("#app");

  function telaLogin(msg = "") {
    document.body.classList.add("tela-login");
    app.innerHTML = `
      <div class="entrada">
        <section class="entrada-marca">
          <img src="marca/elettra-logo.svg" alt="Elettra — Engenharia & Software" />
          <div class="entrada-texto">
            <div class="assinatura">Planeje. Dimensione. <b>Conecte.</b></div>
            <h2>Gestão dos seus projetos, do WhatsApp ao <em>painel</em>.</h2>
          </div>
          <div class="entrada-rodape">© ${new Date().getFullYear()} Elettra</div>
        </section>
        <section class="entrada-form">
          <form class="login" id="form-login">
            <img class="logo-celular" src="marca/elettra-logo.svg" alt="Elettra" />
            <h1>Entrar</h1>
            <p>Use o e-mail e a senha cadastrados no Supabase.</p>
            <label class="campo"><span>E-mail</span><input type="email" name="email" required autocomplete="username" /></label>
            <label class="campo"><span>Senha</span><input type="password" name="senha" required autocomplete="current-password" /></label>
            <div class="erro" id="erro-login">${esc(msg)}</div>
            <button class="btn primario" type="submit">Entrar</button>
          </form>
          <div class="rodape">Elettra · Engenharia &amp; Software</div>
        </section>
      </div>`;
    $("#form-login").addEventListener("submit", async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const { error } = await sb.auth.signInWithPassword({ email: f.get("email"), password: f.get("senha") });
      if (error) {
        $("#erro-login").textContent =
          error.code === "email_not_confirmed"
            ? "E-mail ainda não confirmado. No Supabase, crie o usuário com \"Auto Confirm User\" marcado."
            : error.code === "invalid_credentials"
              ? "E-mail ou senha inválidos (use o usuário criado em Authentication → Users, não o login do site do Supabase)."
              : `Não foi possível entrar: ${error.message}`;
      }
    });
  }

  function telaHub() {
    const todos = estado.projetos.map((p) => ({ p, s: resumo(p) }));
    const ativos = todos.filter(({ p }) => p.status === "em_andamento" || p.status === "planejamento");
    const custoTotal = todos.reduce((s, x) => s + x.s.custo, 0);
    const prox7 = estado.registros.filter((r) => ABERTOS.includes(r.status) && r.data_prevista && diasAte(r.data_prevista) >= 0 && diasAte(r.data_prevista) <= 7).length;
    const atras = estado.registros.filter(atrasado).length;

    const contagem = (k) => k === "todos" ? todos.length : k === "ativos" ? ativos.length : todos.filter(({ p }) => p.status === k).length;
    const chips = [["ativos", "Ativos"], ["todos", "Todos"], ...Object.entries(STATUS_PROJ)]
      .map(([k, n]) => `<button class="chip ${estado.filtroStatus === k ? "ativo" : ""}" data-status="${k}">${n}<span class="n">${contagem(k)}</span></button>`).join("");

    const termo = estado.busca.toLowerCase();
    const lista = todos.filter(({ p }) => {
      if (estado.filtroStatus === "ativos" && !(p.status === "em_andamento" || p.status === "planejamento")) return false;
      if (!["ativos", "todos"].includes(estado.filtroStatus) && p.status !== estado.filtroStatus) return false;
      return !termo || `${p.nome} ${p.cliente || ""}`.toLowerCase().includes(termo);
    }).sort((a, b) => b.s.atrasados - a.s.atrasados || b.s.ultima - a.s.ultima);

    app.innerHTML = `
      <div class="titulo-pagina">
        <div><h1>Central de projetos</h1><div class="sub">${todos.length} projeto(s) · ${estado.registros.length} registro(s)</div></div>
        <div class="acoes"><button class="btn primario" id="novo-projeto">+ Novo projeto</button></div>
      </div>
      <section class="kpis">
        ${kpi("Projetos ativos", ativos.length, `${todos.length} no total`, "var(--acento)")}
        ${kpi("Custo lançado", moedaCurta(custoTotal), "compras, serviços e despesas", "var(--azul)")}
        ${kpi("Prazos em 7 dias", prox7, "entregas e tarefas abertas", "var(--amarelo)")}
        ${kpi("Atrasados", atras, atras ? "precisam de atenção" : "tudo em dia", atras ? "var(--vermelho)" : "var(--verde)")}
      </section>
      ${painelPendencias()}
      <div class="filtros">
        <div class="busca"><input id="busca" type="search" placeholder="Buscar projeto ou cliente…" value="${esc(estado.busca)}" /></div>
        <div class="chips">${chips}</div>
      </div>
      <section class="grade">
        ${lista.map(card).join("")}
        <button class="card novo" id="novo-projeto-2"><span class="mais">+</span>Novo projeto</button>
      </section>
      ${lista.length ? "" : `<p class="fraco" style="margin-top:14px">Nenhum projeto neste filtro.</p>`}`;

    $("#busca").addEventListener("input", (e) => {
      estado.busca = e.target.value; const pos = e.target.selectionStart;
      telaHub(); const b = $("#busca"); b.focus(); b.setSelectionRange(pos, pos);
    });
    app.querySelectorAll("[data-status]").forEach((b) => b.addEventListener("click", () => { estado.filtroStatus = b.dataset.status; telaHub(); }));
    app.querySelectorAll("[data-projeto]").forEach((c) => c.addEventListener("click", () => { location.hash = `#/p/${c.dataset.projeto}`; }));
    $("#novo-projeto").onclick = $("#novo-projeto-2").onclick = () => editarProjeto();

    // painel de tarefas e lembretes
    app.querySelectorAll("[data-pend]").forEach((b) => b.addEventListener("click", () => {
      estado.filtroPend = b.dataset.pend; estado.verTodasPend = false; telaHub();
    }));
    $("#mais-pend")?.addEventListener("click", () => { estado.verTodasPend = !estado.verTodasPend; telaHub(); });
    $("#nova-tarefa").onclick = () => novoItem("tarefa");
    $("#novo-lembrete").onclick = () => novoItem("lembrete");
    $("#novo-lancamento").onclick = () => novoItem("compra");
    ligarAcoesRegistro();
  }

  // Pendências: tarefas e lembretes abertos, itens com etiqueta e atrasados
  const ehPendencia = (r) => ABERTOS.includes(r.status) && (["tarefa", "lembrete"].includes(r.tipo) || ETIQUETAS[r.etiqueta] || atrasado(r));
  const pesoPend = (r) => (r.etiqueta === "urgente" ? 0 : atrasado(r) ? 1 : r.etiqueta === "importante" ? 2 : r.etiqueta === "aguardando" ? 4 : 3);
  const ordemPend = (a, b) => pesoPend(a) - pesoPend(b) ||
    (a.data_prevista || "9999").localeCompare(b.data_prevista || "9999") || (b.created_at || "").localeCompare(a.created_at || "");

  function painelPendencias() {
    const regs = estado.registros;
    const pend = regs.filter(ehPendencia);
    const semana = regs.filter((r) => ABERTOS.includes(r.status) && r.data_prevista && diasAte(r.data_prevista) >= 0 && diasAte(r.data_prevista) <= 7);
    const filtros = {
      abertos: ["Abertos", pend],
      urgente: ["Urgentes", pend.filter((r) => r.etiqueta === "urgente")],
      importante: ["Importantes", pend.filter((r) => r.etiqueta === "importante")],
      aguardando: ["Aguardando", pend.filter((r) => r.etiqueta === "aguardando")],
      atrasados: ["Atrasados", regs.filter(atrasado)],
      semana: ["Próximos 7 dias", semana],
      recentes: ["Últimos lançamentos", null],
    };
    const atual = filtros[estado.filtroPend] ? estado.filtroPend : "abertos";
    let lista = atual === "recentes"
      ? [...regs].sort((a, b) => (b.updated_at || b.created_at || "").localeCompare(a.updated_at || a.created_at || "")).slice(0, 30)
      : [...filtros[atual][1]].sort(ordemPend);
    const total = lista.length;
    if (!estado.verTodasPend) lista = lista.slice(0, 8);

    const chips = Object.entries(filtros).map(([k, [n, l]]) =>
      `<button class="chip ${atual === k ? "ativo" : ""}" data-pend="${k}">${n}${l ? `<span class="n">${l.length}</span>` : ""}</button>`).join("");
    const vazio = { abertos: "Nenhuma tarefa ou lembrete em aberto.", recentes: "Nenhum lançamento ainda." }[atual] || "Nada neste filtro.";

    return `
      <section class="painel painel-pend">
        <header>
          <h2>Tarefas e lembretes</h2>
          <div class="chips">${chips}</div>
          <div class="dir">
            <button class="btn" id="nova-tarefa">+ Tarefa</button>
            <button class="btn" id="novo-lembrete">+ Lembrete</button>
            <button class="btn" id="novo-lancamento">+ Lançamento</button>
          </div>
        </header>
        ${total ? `<ul class="lista-pend">${lista.map(itemPend).join("")}</ul>` : `<div class="vazio">${vazio}</div>`}
        ${total > 8 ? `<button class="mais-itens" id="mais-pend">${estado.verTodasPend ? "Mostrar menos" : `Ver todos (${total})`}</button>` : ""}
      </section>`;
  }

  function itemPend(r) {
    const p = estado.projetos.find((x) => x.id === r.projeto_id);
    const [nomeTipo, icone] = TIPOS[r.tipo] || [r.tipo, "•"];
    const aberto = ABERTOS.includes(r.status);
    const atras = atrasado(r);
    const meta = [
      p ? `<a href="#/p/${p.id}">${esc(p.nome)}</a>` : "",
      nomeTipo,
      r.valor != null ? moeda(r.valor) : "",
      !aberto ? STATUS_REG[r.status] || r.status : "",
    ].filter(Boolean).join(" · ");
    return `
      <li class="pend ${aberto ? "" : "fechado"}">
        ${aberto
          ? `<button class="ok-btn" data-concluir="${r.id}" title="Marcar como concluído" aria-label="Concluir ${esc(r.titulo)}">✓</button>`
          : `<span class="ok-btn feito" aria-hidden="true">✓</span>`}
        <span class="pend-icone" aria-hidden="true">${icone}</span>
        <div class="pend-corpo">
          <div class="pend-titulo"><span>${esc(r.titulo)}</span>${etq(r.etiqueta)}</div>
          <div class="pend-meta">${meta}</div>
          ${r.observacao ? `<div class="pend-obs" title="${esc(r.observacao)}"><b>Obs.:</b> ${esc(r.observacao)}</div>` : ""}
        </div>
        <span class="pend-data ${atras ? "atrasada" : ""}">${r.data_prevista
          ? `${fmtDataCurta(r.data_prevista)}<small>${atras ? "atrasado" : emDias(r.data_prevista)}</small>` : ""}</span>
        <button class="btn icone" data-editar="${r.id}" title="Editar" aria-label="Editar ${esc(r.titulo)}">✎</button>
      </li>`;
  }

  // Abre o formulário já no tipo certo, no último projeto usado (ou no primeiro ativo)
  function novoItem(tipo) {
    if (!estado.projetos.length) { toast("Crie um projeto primeiro."); return; }
    const ativo = estado.projetos.find((p) => p.status === "em_andamento" || p.status === "planejamento");
    const projeto_id = estado.projetos.some((p) => p.id === estado.ultimoProjeto) ? estado.ultimoProjeto : (ativo || estado.projetos[0]).id;
    editarRegistro({ tipo, projeto_id, ...(tipo === "lembrete" ? { data_prevista: hojeISO() } : {}) });
  }

  // Editar, excluir, concluir e trocar status (usado no hub e na tela do projeto)
  function ligarAcoesRegistro() {
    const achar = (id) => estado.registros.find((r) => r.id === id);
    app.querySelectorAll("[data-editar]").forEach((b) => b.addEventListener("click", () => editarRegistro(achar(b.dataset.editar))));
    app.querySelectorAll("[data-concluir]").forEach((b) => b.addEventListener("click", async () => {
      b.disabled = true;
      await tentar(() => api.salvar("registros", { id: b.dataset.concluir, status: "concluido" }), "Concluído ✓");
    }));
    app.querySelectorAll("[data-excluir]").forEach((b) => b.addEventListener("click", async () => {
      const r = achar(b.dataset.excluir);
      if (confirm(`Excluir "${r.titulo}"?`)) await tentar(() => api.excluir("registros", r.id), "Registro excluído");
    }));
    app.querySelectorAll("select[data-status-reg]").forEach((s) => s.addEventListener("change", async () => {
      await tentar(() => api.salvar("registros", { id: s.dataset.statusReg, status: s.value }), "Status atualizado");
    }));
  }

  const kpi = (rot, val, det, cor) =>
    `<div class="kpi" style="--cor:${cor}"><div class="rot">${rot}</div><div class="val">${val}</div><div class="det">${det}</div></div>`;

  function card({ p, s }) {
    const pctTarefas = s.tarefas ? Math.round((s.tarefasOk / s.tarefas) * 100) : 0;
    const pctOrc = p.orcamento ? Math.round((s.custo / p.orcamento) * 100) : 0;
    return `
      <button class="card" data-projeto="${p.id}" aria-label="Abrir projeto ${esc(p.nome)}">
        <div class="card-topo">
          <span class="status s-${p.status}">${STATUS_PROJ[p.status] || p.status}</span>
          ${s.atrasados ? `<span class="pilula-alerta alerta">${s.atrasados} atrasado${s.atrasados > 1 ? "s" : ""}</span>` : ""}
        </div>
        <div>
          <h3>${esc(p.nome)}</h3>
          <div class="cliente">${esc(p.cliente || "Sem cliente informado")}</div>
        </div>
        <div class="metricas">
          <div class="metrica">
            <div class="linha-rot"><span>Tarefas</span><b>${s.tarefasOk}/${s.tarefas}</b></div>
            <div class="barra"><i style="width:${pctTarefas}%"></i></div>
          </div>
          <div class="metrica">
            <div class="linha-rot"><span>Custo${p.orcamento ? " / orçamento" : ""}</span><b>${moedaCurta(s.custo)}${p.orcamento ? ` · ${pctOrc}%` : ""}</b></div>
            <div class="barra ${pctOrc > 100 ? "estouro" : ""}"><i style="width:${Math.min(pctOrc, 100)}%"></i></div>
          </div>
        </div>
        ${s.proximo
          ? `<div class="proximo"><span class="data">${fmtDataCurta(s.proximo.data_prevista)}</span><span class="t">${esc(s.proximo.titulo)}</span><span class="fraco" style="margin-left:auto;white-space:nowrap">${emDias(s.proximo.data_prevista)}</span></div>`
          : `<div class="proximo vazio">Sem prazos futuros</div>`}
        <div class="card-rodape"><span>${s.regs.length} registros · ${s.pendentes} abertos</span><span>${relativo(s.ultima)}</span></div>
      </button>`;
  }

  function telaProjeto(id) {
    const p = estado.projetos.find((x) => x.id === id);
    if (!p) { app.innerHTML = `<a class="voltar" href="#/">← Voltar</a><div class="vazio-grande">Projeto não encontrado.</div>`; return; }
    const s = resumo(p);
    const saldo = p.orcamento ? p.orcamento - s.custo : null;

    const contTipo = Object.fromEntries(Object.keys(TIPOS).map((t) => [t, s.regs.filter((r) => r.tipo === t).length]));
    const chipsTipo = [["todos", "Todos", s.regs.length], ["abertos", "Abertos", s.pendentes],
      ...Object.entries(TIPOS).filter(([t]) => contTipo[t]).map(([t, [n]]) => [t, n, contTipo[t]])]
      .map(([k, n, c]) => `<button class="chip ${estado.filtroTipo === k ? "ativo" : ""}" data-tipo="${k}">${n}<span class="n">${c}</span></button>`).join("");

    const termo = estado.buscaReg.toLowerCase();
    const regs = s.regs.filter((r) => {
      if (estado.filtroTipo === "abertos" ? !ABERTOS.includes(r.status) : estado.filtroTipo !== "todos" && r.tipo !== estado.filtroTipo) return false;
      return !termo || `${r.titulo} ${r.descricao || ""} ${r.observacao || ""} ${r.fornecedor || ""} ${JSON.stringify(r.dados || {})}`.toLowerCase().includes(termo);
    }).sort((a, b) => (b.data_evento || "").localeCompare(a.data_evento || "") || (b.created_at || "").localeCompare(a.created_at || ""));

    const custoPorTipo = TIPOS_CUSTO.map((t) => [t, s.regs.filter((r) => r.tipo === t && r.status !== "cancelado").reduce((a, r) => a + Number(r.valor || 0), 0)]);
    const prazos = [...s.regs.filter(atrasado), ...s.proximos.filter((r) => !atrasado(r))].slice(0, 8);

    app.innerHTML = `
      <a class="voltar" href="#/">← Todos os projetos</a>
      <div class="cab-projeto">
        <div>
          <h1>${esc(p.nome)}</h1>
          <div class="meta">
            <span class="status s-${p.status}">${STATUS_PROJ[p.status] || p.status}</span>
            ${p.cliente ? `<span>Cliente: <b style="color:var(--texto)">${esc(p.cliente)}</b></span>` : ""}
            <span class="mono">${fmtData(p.data_inicio)} → ${fmtData(p.data_previsao)}</span>
            ${p.data_previsao ? `<span class="fraco">${emDias(p.data_previsao)}</span>` : ""}
          </div>
        </div>
        <div class="acoes">
          <button class="btn" id="editar-projeto">Editar projeto</button>
          <button class="btn perigo" id="excluir-projeto">Excluir</button>
          <button class="btn" id="tarefa-projeto">+ Tarefa</button>
          <button class="btn" id="lembrete-projeto">+ Lembrete</button>
          <button class="btn primario" id="novo-registro">+ Registro</button>
        </div>
      </div>
      ${p.descricao ? `<p class="descricao">${esc(p.descricao)}</p>` : ""}
      <section class="kpis">
        ${kpi("Custo lançado", moeda(s.custo), p.orcamento ? `${Math.round((s.custo / p.orcamento) * 100)}% do orçamento` : "sem orçamento definido", "var(--azul)")}
        ${kpi("Orçamento", moeda(p.orcamento), saldo == null ? "—" : `saldo ${moeda(saldo)}`, saldo != null && saldo < 0 ? "var(--vermelho)" : "var(--acento)")}
        ${kpi("Tarefas", `${s.tarefasOk}/${s.tarefas}`, `${s.pendentes} itens em aberto`, "var(--verde)")}
        ${kpi("Atrasados", s.atrasados, s.proximo ? `próximo: ${fmtDataCurta(s.proximo.data_prevista)}` : "sem prazos futuros", s.atrasados ? "var(--vermelho)" : "var(--amarelo)")}
      </section>
      <div class="colunas">
        <section class="painel">
          <header>
            <h2>Registros</h2>
            <div class="chips">${chipsTipo}</div>
            <div class="dir"><input id="busca-reg" type="search" placeholder="Filtrar…" value="${esc(estado.buscaReg)}" style="width:180px;padding:6px 10px" /></div>
          </header>
          ${regs.length ? `
          <div class="tabela-wrap"><table>
            <thead><tr><th>Tipo</th><th>Descrição</th><th class="num">Valor</th><th>Data</th><th>Prazo</th><th>Status</th><th></th></tr></thead>
            <tbody>${regs.map(linhaRegistro).join("")}</tbody>
          </table></div>` : `<div class="vazio">Nenhum registro${s.regs.length ? " neste filtro" : ". Mande uma mensagem pro agente no WhatsApp ou clique em “+ Registro”"}.</div>`}
        </section>
        <aside style="display:grid;gap:16px">
          <section class="painel">
            <header><h2>Prazos e pendências</h2></header>
            ${prazos.length ? `<ul class="lista-prazos">${prazos.map((r) => `
              <li><span class="d ${atrasado(r) ? "atrasada" : ""}">${r.data_prevista ? fmtDataCurta(r.data_prevista) : "—"}</span>
                <span><span class="reg-titulo">${esc(r.titulo)}</span><br><span class="em">${TIPOS[r.tipo]?.[0] || r.tipo} · ${atrasado(r) ? "ATRASADO" : emDias(r.data_prevista)}</span></span></li>`).join("")}</ul>`
              : `<div class="vazio">Nada pendente com prazo.</div>`}
          </section>
          <section class="painel">
            <header><h2>Custos por categoria</h2></header>
            <div class="resumo-tipos">
              ${custoPorTipo.map(([t, v]) => `<div><span>${TIPOS[t][1]} ${TIPOS[t][0]}</span><b>${moeda(v)}</b></div>`).join("")}
              <div style="border-top:1px solid var(--linha);margin-top:4px;padding-top:10px"><span>Total</span><b>${moeda(s.custo)}</b></div>
            </div>
          </section>
        </aside>
      </div>`;

    $("#editar-projeto").onclick = () => editarProjeto(p);
    $("#novo-registro").onclick = () => editarRegistro({ projeto_id: p.id });
    $("#excluir-projeto").onclick = async () => {
      if (!confirm(`Excluir o projeto "${p.nome}" e TODOS os ${s.regs.length} registros? Isso não pode ser desfeito.`)) return;
      await tentar(() => api.excluir("projetos", p.id), "Projeto excluído");
      location.hash = "#/";
    };
    app.querySelectorAll("[data-tipo]").forEach((b) => b.addEventListener("click", () => { estado.filtroTipo = b.dataset.tipo; telaProjeto(id); }));
    $("#busca-reg").addEventListener("input", (e) => {
      estado.buscaReg = e.target.value; const pos = e.target.selectionStart;
      telaProjeto(id); const b = $("#busca-reg"); b.focus(); b.setSelectionRange(pos, pos);
    });
    $("#tarefa-projeto").onclick = () => editarRegistro({ projeto_id: p.id, tipo: "tarefa" });
    $("#lembrete-projeto").onclick = () => editarRegistro({ projeto_id: p.id, tipo: "lembrete", data_prevista: hojeISO() });
    ligarAcoesRegistro();
  }

  function linhaRegistro(r) {
    const [nomeTipo, icone] = TIPOS[r.tipo] || [r.tipo, "•"];
    const extras = Object.entries(r.dados || {}).filter(([, v]) => v !== "" && v != null)
      .map(([k, v]) => `<span>${esc(k)}: ${esc(typeof v === "object" ? JSON.stringify(v) : v)}</span>`).join("");
    const opcoes = Object.entries(STATUS_REG).map(([k, n]) => `<option value="${k}" ${r.status === k ? "selected" : ""}>${n}</option>`).join("");
    return `<tr>
      <td><span class="tipo"><i>${icone}</i>${nomeTipo}</span></td>
      <td>
        <div class="reg-titulo">${esc(r.titulo)} ${etq(r.etiqueta)}</div>
        ${r.fornecedor ? `<div class="reg-desc">Fornecedor: ${esc(r.fornecedor)}</div>` : ""}
        ${r.descricao ? `<div class="reg-desc">${esc(r.descricao)}</div>` : ""}
        ${r.observacao ? `<div class="reg-obs"><b>Obs.:</b> ${esc(r.observacao)}</div>` : ""}
        ${extras ? `<div class="extras">${extras}</div>` : ""}
        <div class="origem">via ${r.origem === "whatsapp" ? "WhatsApp" : "HUD"}</div>
      </td>
      <td class="num">${r.valor != null ? moeda(r.valor) : "<span class='fraco'>—</span>"}</td>
      <td class="data">${fmtData(r.data_evento)}</td>
      <td class="data ${atrasado(r) ? "atrasada" : ""}">${r.data_prevista ? fmtData(r.data_prevista) : "—"}</td>
      <td><select class="status-inline s-${r.status}" data-status-reg="${r.id}" aria-label="Status">${opcoes}</select></td>
      <td class="acoes-linha">
        <button class="btn icone" data-editar="${r.id}" title="Editar" aria-label="Editar">✎</button>
        <button class="btn icone" data-excluir="${r.id}" title="Excluir" aria-label="Excluir">🗑</button>
      </td>
    </tr>`;
  }

  // ------------------------------------------------------------------
  // Formulários (modal)
  // ------------------------------------------------------------------
  const modal = $("#modal");
  modal.querySelectorAll("[data-fechar]").forEach((b) => b.addEventListener("click", () => modal.close()));

  function abrirModal(titulo, html, aoSalvar) {
    $("#modal-titulo").textContent = titulo;
    $("#modal-corpo").innerHTML = html;
    const form = $("#modal-form");
    form.onsubmit = async (e) => {
      e.preventDefault();
      const ok = await aoSalvar(new FormData(form));
      if (ok !== false) modal.close();
    };
    modal.showModal();
    modal.querySelector("input, select, textarea")?.focus();
  }

  const campo = (rot, html, cheio, cls = "") => `<label class="campo ${cheio ? "cheio" : ""} ${cls}"><span>${rot}</span>${html}</label>`;
  const inp = (nome, valor, tipo = "text", extra = "") => `<input name="${nome}" type="${tipo}" value="${esc(valor ?? "")}" ${extra} />`;
  const sel = (nome, opcoes, valor) => `<select name="${nome}">${Object.entries(opcoes).map(([k, n]) => `<option value="${k}" ${valor === k ? "selected" : ""}>${Array.isArray(n) ? `${n[1]} ${n[0]}` : n}</option>`).join("")}</select>`;
  const txt = (nome, valor) => `<textarea name="${nome}">${esc(valor ?? "")}</textarea>`;
  const vazioNulo = (v) => { v = (v ?? "").toString().trim(); return v === "" ? null : v; };
  const numero = (v) => { v = vazioNulo(v); if (v == null) return null; const n = Number(v.replace(/\./g, "").replace(",", ".")); return isNaN(n) ? null : n; };
  const numTexto = (v) => (v == null ? "" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

  function editarProjeto(p = {}) {
    abrirModal(p.id ? "Editar projeto" : "Novo projeto", `
      ${campo("Nome do projeto *", inp("nome", p.nome, "text", "required"), true)}
      ${campo("Cliente", inp("cliente", p.cliente))}
      ${campo("Status", sel("status", STATUS_PROJ, p.status || "em_andamento"))}
      ${campo("Início", inp("data_inicio", p.data_inicio, "date"))}
      ${campo("Previsão de conclusão", inp("data_previsao", p.data_previsao, "date"))}
      ${campo("Orçamento (R$)", inp("orcamento", numTexto(p.orcamento), "text", 'inputmode="decimal" placeholder="0,00"'))}
      <span></span>
      ${campo("Descrição", txt("descricao", p.descricao), true)}`,
      async (f) => tentar(() => api.salvar("projetos", {
        ...(p.id ? { id: p.id } : {}),
        nome: f.get("nome").trim(), cliente: vazioNulo(f.get("cliente")), status: f.get("status"),
        data_inicio: vazioNulo(f.get("data_inicio")), data_previsao: vazioNulo(f.get("data_previsao")),
        orcamento: numero(f.get("orcamento")), descricao: vazioNulo(f.get("descricao")),
      }), p.id ? "Projeto atualizado" : "Projeto criado"));
  }

  function editarRegistro(r = {}) {
    const dadosTxt = Object.entries(r.dados || {}).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join("\n");
    const projetos = Object.fromEntries(estado.projetos.map((p) => [p.id, p.nome]));
    const tipo = r.tipo || "compra";
    const titulos = { tarefa: ["Nova tarefa", "Editar tarefa"], lembrete: ["Novo lembrete", "Editar lembrete"] };
    const [tNovo, tEditar] = titulos[tipo] || ["Novo registro", "Editar registro"];
    const rotPrazo = (t) => (t === "lembrete" ? "Lembrar em" : t === "tarefa" ? "Prazo" : "Prazo / previsão de entrega");
    const exemplo = { tarefa: "Ex: Emitir ART de execução", lembrete: "Ex: Cobrar NF do fornecedor" }[tipo] || "Ex: Compra de cabeamento";
    abrirModal(r.id ? tEditar : tNovo, `
      ${campo("Projeto", sel("projeto_id", projetos, r.projeto_id), true)}
      ${campo("Título *", inp("titulo", r.titulo, "text", `required placeholder="${exemplo}"`), true)}
      ${campo("Tipo", sel("tipo", TIPOS, tipo))}
      ${campo("Etiqueta", sel("etiqueta", { "": "Normal", ...ETIQUETAS }, r.etiqueta || ""))}
      ${campo(`<span id="rot-prazo">${rotPrazo(tipo)}</span>`, inp("data_prevista", r.data_prevista, "date"))}
      ${campo("Status", sel("status", STATUS_REG, r.status || "pendente"))}
      ${campo("Valor (R$)", inp("valor", numTexto(r.valor), "text", 'inputmode="decimal" placeholder="0,00"'), false, "so-lancamento")}
      ${campo("Fornecedor", inp("fornecedor", r.fornecedor), false, "so-lancamento")}
      ${campo("Data do lançamento", inp("data_evento", r.data_evento || hojeISO(), "date"), false, "so-lancamento")}
      <span class="so-lancamento"></span>
      ${campo("Descrição", txt("descricao", r.descricao), true)}
      ${campo("Observação", `<textarea name="observacao" placeholder="Anotações, combinados, pendências…">${esc(r.observacao ?? "")}</textarea>`, true)}
      ${campo("Campos extras (um por linha, “chave: valor”)", `<textarea name="dados" placeholder="quantidade: 2.000 m\nNF: 12345">${esc(dadosTxt)}</textarea>`, true, "so-lancamento")}`,
      async (f) => {
        const dados = {};
        String(f.get("dados") || "").split("\n").forEach((l) => {
          const i = l.indexOf(":"); if (i > 0) dados[l.slice(0, i).trim()] = l.slice(i + 1).trim();
        });
        const etiqueta = vazioNulo(f.get("etiqueta"));
        const observacao = vazioNulo(f.get("observacao"));
        estado.ultimoProjeto = f.get("projeto_id");
        const tipoSalvo = f.get("tipo");
        return tentar(() => api.salvar("registros", {
          ...(r.id ? { id: r.id } : { origem: "hud" }),
          projeto_id: f.get("projeto_id"), tipo: tipoSalvo, status: f.get("status"),
          titulo: f.get("titulo").trim(), valor: numero(f.get("valor")), fornecedor: vazioNulo(f.get("fornecedor")),
          data_evento: vazioNulo(f.get("data_evento")) || hojeISO(), data_prevista: vazioNulo(f.get("data_prevista")),
          descricao: vazioNulo(f.get("descricao")), dados,
          // só envia a etiqueta quando usada (funciona mesmo antes de rodar a atualização do banco)
          ...(etiqueta || r.etiqueta ? { etiqueta } : {}),
          ...(observacao || r.observacao ? { observacao } : {}),
        }), r.id ? "Alterações salvas" : `Adicionado: ${f.get("titulo").trim()}`);
      });
    const corpo = $("#modal-corpo");
    corpo.dataset.tipo = tipo;
    corpo.querySelector('select[name="tipo"]').addEventListener("change", (e) => {
      corpo.dataset.tipo = e.target.value; $("#rot-prazo").textContent = rotPrazo(e.target.value);
    });
    if (!r.id) corpo.querySelector('input[name="titulo"]').focus();
  }

  async function tentar(fn, msgOk) {
    try { await fn(); toast(msgOk); await recarregar(); return true; }
    catch (e) { console.error(e); toast("Erro: " + (e.message || e)); return false; }
  }

  // ------------------------------------------------------------------
  // Rotas, sessão e tempo real
  // ------------------------------------------------------------------
  let rotaAtual = "";
  function rotear() {
    document.body.classList.remove("tela-login");
    const m = location.hash.match(/^#\/p\/(.+)$/);
    const rota = m ? `p:${m[1]}` : "hub";
    if (rota !== rotaAtual) { estado.filtroTipo = "todos"; estado.buscaReg = ""; rotaAtual = rota; window.scrollTo(0, 0); }
    if (m) telaProjeto(decodeURIComponent(m[1])); else telaHub();
  }
  window.addEventListener("hashchange", rotear);

  setInterval(() => { $("#relogio").textContent = new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); }, 1000);

  let canal = null;
  function aoVivo() {
    if (canal) return;
    let t;
    canal = sb.channel("hud")
      .on("postgres_changes", { event: "*", schema: "public", table: "registros" }, () => { clearTimeout(t); t = setTimeout(recarregar, 400); })
      .on("postgres_changes", { event: "*", schema: "public", table: "projetos" }, () => { clearTimeout(t); t = setTimeout(recarregar, 400); })
      .subscribe((s) => { $("#ao-vivo").hidden = s !== "SUBSCRIBED"; });
  }

  async function iniciar() {
    app.innerHTML = `<div class="carregando">carregando…</div>`;
    if (DEMO) {
      $("#selo-demo").hidden = false;
      $("#selo-demo").title = "Dados de exemplo salvos só neste navegador. Configure o config.js para usar o banco real.";
      return recarregar();
    }
    $("#btn-sair").onclick = () => sb.auth.signOut();
    sb.auth.onAuthStateChange((_ev, sessao) => {
      $("#btn-sair").hidden = !sessao;
      if (sessao) { recarregar().catch((e) => { app.innerHTML = `<div class="vazio-grande">Erro ao carregar: ${esc(e.message)}</div>`; }); aoVivo(); }
      else { if (canal) { sb.removeChannel(canal); canal = null; } $("#ao-vivo").hidden = true; telaLogin(); }
    });
  }

  iniciar();
})();

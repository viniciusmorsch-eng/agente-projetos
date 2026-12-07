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
    etapa: ["Etapa", "🧱"], agendamento: ["Agendamento", "📅"],
  };
  const TIPOS_CUSTO = ["compra", "servico", "despesa"];
  const ABERTOS = ["pendente", "em_andamento", "atrasado"];
  // Etiquetas de prioridade (vazio = normal)
  const ETIQUETAS = { urgente: "Urgente", importante: "Importante", aguardando: "Aguardando" };
  const etq = (k) => (ETIQUETAS[k] ? `<span class="etq e-${k}">${ETIQUETAS[k]}</span>` : "");
  // Processos iniciais (a lista é editável; no banco ela fica na tabela "processos")
  const PROCESSOS_PADRAO = [
    "Levantamento e visita técnica", "Projeto em elaboração", "Aguardando aprovação do cliente",
    "Aguardando aprovação da concessionária", "Compra de material inicial", "Aguardando chegada de material",
    "Execução em andamento", "Compra de material complementar", "Aguardando liberação por terceiro",
    "Testes e comissionamento", "Entrega ao cliente",
  ];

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
      if (raw) {
        const d = JSON.parse(raw);
        if (!d.processos) { d.processos = processosPadrao(); this.gravar(d); } // dados de exemplo de antes dos processos
        return d;
      }
      const s = semente(); localStorage.setItem(this.chave, JSON.stringify(s)); return s;
    },
    gravar(d) { localStorage.setItem(this.chave, JSON.stringify(d)); },
  };

  function processosPadrao() {
    const agora = new Date().toISOString();
    return PROCESSOS_PADRAO.map((nome, i) => ({ id: uid(), nome, ordem: (i + 1) * 10, created_at: agora, updated_at: agora }));
  }

  function semente() {
    const h = parseData(hojeISO());
    const d = (n) => { const x = new Date(h); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
    const agora = new Date().toISOString();
    const p1 = uid(), p2 = uid(), p3 = uid();
    const processos = processosPadrao();
    const proc = (nome) => processos.find((x) => x.nome === nome).id;
    const r = (projeto_id, o) => ({
      id: uid(), projeto_id, tipo: "nota", descricao: null, valor: null, fornecedor: null, data_evento: d(0), data_prevista: null, data_inicio: null, hora: null,
      status: "pendente", dados: {}, origem: "whatsapp", created_at: agora, updated_at: agora, ...o,
      data_conclusao: o.status === "concluido" ? o.data_conclusao || o.data_prevista || o.data_evento || d(0) : null,
    });
    return {
      processos,
      projetos: [
        { id: p1, nome: "BESS Solturi", cliente: "Solturi Energia", descricao: "Sistema de armazenamento em baterias (BESS) 500 kWh / 250 kW com integração à usina FV existente.", status: "em_andamento", processo_id: proc("Aguardando chegada de material"), processo_desde: d(-6), data_inicio: d(-40), data_previsao: d(55), orcamento: 1850000, created_at: agora, updated_at: agora },
        { id: p2, nome: "Usina FV Fazenda Boa Vista", cliente: "Agro Boa Vista", descricao: "Usina solar de solo 1,2 MWp.", status: "planejamento", processo_id: proc("Aguardando aprovação da concessionária"), processo_desde: d(-6), data_inicio: d(10), data_previsao: d(120), orcamento: 4200000, created_at: agora, updated_at: agora },
        { id: p3, nome: "Retrofit SE Galpão Norte", cliente: "LogNorte", descricao: "Substituição de painéis e proteção da subestação.", status: "pausado", processo_id: proc("Aguardando liberação por terceiro"), processo_desde: d(-15), data_inicio: d(-90), data_previsao: d(-5), orcamento: 320000, created_at: agora, updated_at: agora },
      ],
      registros: [
        r(p1, { tipo: "compra", titulo: "Compra de cabeamento CC e CA", valor: 48750, fornecedor: "Prysmian", data_evento: d(-3), data_prevista: d(9), status: "pendente", dados: { "cabo CC": "6 mm² · 2.000 m", "cabo CA": "95 mm² · 400 m", NF: "pendente" } }),
        r(p1, { tipo: "compra", titulo: "Containers de baterias LFP", valor: 1120000, fornecedor: "BYD", data_evento: d(-25), data_prevista: d(21), status: "em_andamento", dados: { quantidade: "2 containers" } }),
        r(p1, { tipo: "compra", titulo: "PCS 250 kW", valor: 285000, fornecedor: "Sungrow", data_evento: d(-20), data_prevista: d(-2), status: "atrasado" }),
        r(p1, { tipo: "servico", titulo: "Base civil e eletrocalhas", valor: 96000, fornecedor: "Construtora Delta", data_evento: d(-12), data_prevista: d(4), status: "em_andamento" }),
        r(p1, { tipo: "tarefa", titulo: "Aprovar projeto executivo na concessionária", data_evento: d(-30), data_prevista: d(-29), data_conclusao: d(-31), status: "concluido" }),
        r(p1, { tipo: "etapa", titulo: "Projeto executivo", data_inicio: d(-46), data_prevista: d(-32), data_conclusao: d(-29), status: "concluido", origem: "hud" }),
        r(p1, { tipo: "etapa", titulo: "Mobilização e canteiro", data_inicio: d(-30), data_prevista: d(-24), data_conclusao: d(-26), status: "concluido", origem: "hud" }),
        r(p1, { tipo: "etapa", titulo: "Base civil e eletrocalhas", data_inicio: d(-22), data_prevista: d(4), status: "em_andamento", origem: "hud" }),
        r(p1, { tipo: "etapa", titulo: "Montagem elétrica do PCS", data_inicio: d(-9), data_prevista: d(-2), status: "em_andamento", origem: "hud" }),
        r(p1, { tipo: "etapa", titulo: "Montagem dos containers", data_inicio: d(6), data_prevista: d(24), status: "pendente", origem: "hud" }),
        r(p1, { tipo: "etapa", titulo: "Comissionamento", data_inicio: d(40), data_prevista: d(48), status: "pendente", origem: "hud" }),
        r(p1, { tipo: "agendamento", titulo: "Visita técnica com o cliente", data_prevista: d(2), hora: "14:00", status: "pendente" }),
        r(p1, { tipo: "agendamento", titulo: "Descarga dos containers (guindaste)", data_prevista: d(21), hora: "08:00", status: "pendente", etiqueta: "importante", origem: "hud" }),
        r(p1, { tipo: "agendamento", titulo: "Reunião de obra semanal", data_prevista: d(-5), hora: "09:30", status: "concluido", origem: "hud" }),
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
      const [p, r, pr] = await Promise.all([
        sb.from("projetos").select("*").order("nome"),
        sb.from("registros").select("*").order("data_evento", { ascending: false }).limit(10000),
        sb.from("processos").select("*").order("ordem").order("nome"),
      ]);
      if (p.error) throw p.error; if (r.error) throw r.error;
      // sem a tabela de processos (banco antes da atualização), a HUD segue funcionando sem eles
      if (pr.error) console.warn("Processos indisponíveis: rode supabase/atualizacao-processos.sql", pr.error);
      return { projetos: p.data, registros: r.data, processos: pr.error ? null : pr.data };
    },
    // grava (cria ou altera) e devolve a linha salva
    async salvar(tabela, obj) {
      if (DEMO) {
        const d = demo.ler(); const lista = d[tabela]; const agora = new Date().toISOString();
        let salvo;
        // no banco a data de conclusão é marcada por um gatilho; aqui a demonstração faz o mesmo
        const conclusao = (antes) => {
          if (tabela !== "registros") return {};
          const st = obj.status ?? antes?.status;
          if (st !== "concluido") return { data_conclusao: null };
          return antes?.status === "concluido" ? {} : { data_conclusao: obj.data_conclusao || hojeISO() };
        };
        if (obj.id) {
          const i = lista.findIndex((x) => x.id === obj.id);
          // no banco quem marca o "desde" é um gatilho; aqui a demonstração faz o mesmo
          const desde = tabela === "projetos" && "processo_id" in obj && obj.processo_id !== lista[i].processo_id
            ? { processo_desde: obj.processo_id ? agora : null } : {};
          salvo = lista[i] = { ...lista[i], ...obj, ...desde, ...conclusao(lista[i]), updated_at: agora };
        } else {
          salvo = { ...obj, ...conclusao(null), id: uid(), created_at: agora, updated_at: agora };
          if (tabela === "projetos" && obj.processo_id) salvo.processo_desde = agora;
          lista.push(salvo);
        }
        demo.gravar(d); return salvo;
      }
      const { id, created_at, updated_at, ...campos } = obj;
      const q = id ? sb.from(tabela).update(campos).eq("id", id) : sb.from(tabela).insert(campos);
      const { data, error } = await q.select().single();
      if (error) {
        // banco antes da atualização do cronograma (tipos etapa/agendamento ou colunas novas)
        if (/registros_tipo_check|data_inicio|data_conclusao|'hora'/.test(error.message || "")) {
          throw new Error("rode supabase/atualizacao-cronograma.sql no Supabase para usar etapas e agendamentos.");
        }
        throw error;
      }
      return data;
    },
    // envia um arquivo para a pasta "anexos" e devolve o item da lista de anexos do registro
    async enviarArquivo(arquivo) {
      const nome = arquivo.name, tipo = arquivo.type || "application/octet-stream";
      if (DEMO) {
        if (arquivo.size > 1024 * 1024) throw new Error(`"${nome}": no modo demonstração o limite é 1 MB por arquivo.`);
        const url = await new Promise((ok, erro) => {
          const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => erro(fr.error); fr.readAsDataURL(arquivo);
        });
        return { caminho: `demo/${uid()}`, nome, tipo, tamanho: arquivo.size, url };
      }
      if (arquivo.size > LIMITE_ARQUIVO) throw new Error(`"${nome}" passa de 50 MB, o limite para anexos.`);
      const caminho = `hud/${new Date().toISOString().slice(0, 7)}/${uid().slice(0, 8)}-${nomeSeguro(nome)}`;
      const { error } = await sb.storage.from("anexos").upload(caminho, arquivo, { contentType: tipo });
      if (error) throw new Error(/bucket not found/i.test(error.message) ? "Pasta de anexos não existe: rode supabase/atualizacao-anexos.sql" : error.message);
      return { caminho, nome, tipo, tamanho: arquivo.size };
    },
    async apagarArquivos(caminhos) {
      caminhos = caminhos.filter((c) => !c.startsWith("demo/"));
      if (DEMO || !caminhos.length) return;
      const { error } = await sb.storage.from("anexos").remove(caminhos);
      if (error) console.warn("Arquivos não apagados do Storage:", error.message);
    },
    async excluir(tabela, id) {
      // arquivos anexados aos registros que vão sumir
      const regs = tabela === "registros" ? estado.registros.filter((r) => r.id === id)
        : tabela === "projetos" ? estado.registros.filter((r) => r.projeto_id === id) : [];
      const arquivos = regs.flatMap((r) => (r.anexos || []).map((a) => a.caminho));
      if (DEMO) {
        const d = demo.ler(); d[tabela] = d[tabela].filter((x) => x.id !== id);
        if (tabela === "projetos") d.registros = d.registros.filter((x) => x.projeto_id !== id);
        if (tabela === "processos") d.projetos.forEach((p) => { if (p.processo_id === id) { p.processo_id = null; p.processo_desde = null; } });
        demo.gravar(d); return;
      }
      const { error } = await sb.from(tabela).delete().eq("id", id); if (error) throw error;
      await this.apagarArquivos(arquivos);
    },
  };

  // ------------------------------------------------------------------
  // Anexos (fotos, PDFs, documentos)
  // ------------------------------------------------------------------
  const LIMITE_ARQUIVO = 50 * 1024 * 1024;
  const nomeSeguro = (nome) => {
    const i = nome.lastIndexOf("."), ext = i > 0 ? nome.slice(i) : "", base = i > 0 ? nome.slice(0, i) : nome;
    const limpa = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
    return (limpa(base).slice(0, 70) || "arquivo") + limpa(ext);
  };
  const tamanhoArq = (n) => (!n ? "" : n >= 1048576 ? `${(n / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const iconeArq = (tipo = "") => (tipo.startsWith("image/") ? "🖼" : tipo === "application/pdf" ? "📄" : "📎");
  const anexosDe = (r) => (Array.isArray(r.anexos) ? r.anexos : []);
  const botaoAnexo = (a, chave) =>
    `<button type="button" class="anexo" data-anexo="${chave}" title="Abrir ${esc(a.nome)}${a.tamanho ? ` · ${tamanhoArq(a.tamanho)}` : ""}"><i aria-hidden="true">${iconeArq(a.tipo)}</i><span>${esc(a.nome)}</span></button>`;

  // abre numa aba nova (fotos e PDFs aparecem no navegador; os demais baixam com o nome original)
  async function abrirAnexo(a) {
    const aba = window.open("", "_blank");
    try {
      let url;
      if (a.url) url = URL.createObjectURL(await (await fetch(a.url)).blob()); // demonstração
      else {
        const ver = /^image\/|^application\/pdf$|^text\/plain$/.test(a.tipo || "");
        const { data, error } = await sb.storage.from("anexos").createSignedUrl(a.caminho, 600, ver ? undefined : { download: a.nome });
        if (error) throw error;
        url = data.signedUrl;
      }
      if (aba) aba.location.href = url; else location.href = url;
    } catch (e) {
      aba?.close(); console.error(e); toast("Não consegui abrir o arquivo: " + (e.message || e));
    }
  }

  // ------------------------------------------------------------------
  // Estado
  // ------------------------------------------------------------------
  const estado = {
    projetos: [], registros: [], processos: [], comProcessos: true, filtroStatus: "ativos", busca: "", filtroTipo: "todos", buscaReg: "",
    filtroPend: "abertos", verTodasPend: false, ultimoProjeto: null,
    // cronograma do projeto: compacto ou completo, vista (mes | linha) e mês mostrado (AAAA-MM-01)
    comCronograma: true, cronoAberto: false, cronoVista: "mes", cronoMes: null,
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
    // banco antes da atualização do cronograma: os registros não têm a coluna data_conclusao
    estado.comCronograma = DEMO || !d.registros.length || d.registros.some((r) => "data_conclusao" in r);
    estado.comProcessos = Array.isArray(d.processos);
    estado.processos = [...(d.processos || [])].sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.nome.localeCompare(b.nome));
    rotear();
  }

  // ------------------------------------------------------------------
  // Processo atual (etapa em que o projeto está)
  // ------------------------------------------------------------------
  const nomeProcesso = (p) => estado.processos.find((x) => x.id === p.processo_id)?.nome || "";
  const proxOrdem = () => estado.processos.reduce((m, x) => Math.max(m, x.ordem ?? 0), 0) + 10;
  // devolve o id do processo com esse nome (sem diferenciar maiúsculas), criando no fim da lista se não existir
  async function garantirProcesso(nome) {
    nome = nome.trim();
    const existe = estado.processos.find((x) => x.nome.toLowerCase() === nome.toLowerCase());
    if (existe) return existe.id;
    const novo = await api.salvar("processos", { nome, ordem: proxOrdem() });
    estado.processos.push(novo);
    return novo.id;
  }
  // opções do seletor de processo: os da lista + criar um novo (+ editar a lista, no seletor rápido)
  const opcoesProcesso = (atual, comEditar) => `
    <option value="" ${atual ? "" : "selected"}>— Sem processo definido —</option>
    ${estado.processos.map((x) => `<option value="${x.id}" ${x.id === atual ? "selected" : ""}>${esc(x.nome)}</option>`).join("")}
    <option value="__novo">＋ Outro (criar novo processo)…</option>
    ${comEditar ? `<option value="__editar">✎ Editar lista de processos…</option>` : ""}`;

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
      return !termo || `${p.nome} ${p.cliente || ""} ${nomeProcesso(p)}`.toLowerCase().includes(termo);
    }).sort((a, b) => b.s.atrasados - a.s.atrasados || b.s.ultima - a.s.ultima);

    app.innerHTML = `
      <div class="titulo-pagina">
        <div><h1>Central de projetos</h1><div class="sub">${todos.length} projeto(s) · ${estado.registros.length} registro(s)</div></div>
        <div class="acoes">
          ${estado.comProcessos ? `<button class="btn" id="editar-processos" title="Editar a lista de processos (etapas) dos projetos">Processos</button>` : ""}
          <button class="btn primario" id="novo-projeto">+ Novo projeto</button>
        </div>
      </div>
      <section class="kpis">
        ${kpi("Projetos ativos", ativos.length, `${todos.length} no total`, "var(--acento)")}
        ${kpi("Custo lançado", moedaCurta(custoTotal), "compras, serviços e despesas", "var(--azul)")}
        ${kpi("Prazos em 7 dias", prox7, "entregas e tarefas abertas", "var(--amarelo)")}
        ${kpi("Atrasados", atras, atras ? "precisam de atenção" : "tudo em dia", atras ? "var(--vermelho)" : "var(--verde)")}
      </section>
      <div class="filtros">
        <div class="busca"><input id="busca" type="search" placeholder="Buscar projeto, cliente ou processo…" value="${esc(estado.busca)}" /></div>
        <div class="chips">${chips}</div>
      </div>
      <section class="grade">
        ${lista.map(card).join("")}
        <button class="card novo" id="novo-projeto-2"><span class="mais">+</span>Novo projeto</button>
      </section>
      ${lista.length ? "" : `<p class="fraco" style="margin-top:14px">Nenhum projeto neste filtro.</p>`}
      ${painelPendencias()}`;

    $("#busca").addEventListener("input", (e) => {
      estado.busca = e.target.value; const pos = e.target.selectionStart;
      telaHub(); const b = $("#busca"); b.focus(); b.setSelectionRange(pos, pos);
    });
    app.querySelectorAll("[data-status]").forEach((b) => b.addEventListener("click", () => { estado.filtroStatus = b.dataset.status; telaHub(); }));
    app.querySelectorAll("[data-projeto]").forEach((c) => c.addEventListener("click", () => { location.hash = `#/p/${c.dataset.projeto}`; }));
    $("#novo-projeto").onclick = $("#novo-projeto-2").onclick = () => editarProjeto();
    $("#editar-processos")?.addEventListener("click", editarProcessos);

    // painel de tarefas e lembretes
    app.querySelectorAll("[data-pend]").forEach((b) => b.addEventListener("click", () => {
      estado.filtroPend = b.dataset.pend; estado.verTodasPend = false; telaHub();
    }));
    $("#mais-pend")?.addEventListener("click", () => { estado.verTodasPend = !estado.verTodasPend; telaHub(); });
    ligarMenuNovo("novo-hub-item", novoItem);
    ligarAcoesRegistro();
  }

  // Pendências: tarefas e lembretes abertos, itens com etiqueta e atrasados
  const ehPendencia = (r) => ABERTOS.includes(r.status) && (["tarefa", "lembrete", "agendamento"].includes(r.tipo) || ETIQUETAS[r.etiqueta] || atrasado(r));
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
            ${menuNovo("novo-hub-item", false)}
          </div>
        </header>
        ${total ? `<ul class="lista-pend">${lista.map((r) => itemPend(r)).join("")}</ul>` : `<div class="vazio">${vazio}</div>`}
        ${total > 8 ? `<button class="mais-itens" id="mais-pend">${estado.verTodasPend ? "Mostrar menos" : `Ver todos (${total})`}</button>` : ""}
      </section>`;
  }

  // noProjeto: item mostrado dentro do próprio projeto (sem o nome do projeto nem o tipo)
  function itemPend(r, noProjeto = false) {
    const p = noProjeto ? null : estado.projetos.find((x) => x.id === r.projeto_id);
    const [nomeTipo, icone] = TIPOS[r.tipo] || [r.tipo, "•"];
    const aberto = ABERTOS.includes(r.status);
    const atras = atrasado(r);
    const meta = [
      p ? `<a href="#/p/${p.id}">${esc(p.nome)}</a>` : "",
      noProjeto ? "" : nomeTipo,
      r.fornecedor ? esc(r.fornecedor) : "",
      r.valor != null ? moeda(r.valor) : "",
      anexosDe(r).length ? `📎 ${anexosDe(r).length}` : "",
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
          ? `${fmtDataCurta(r.data_prevista)}<small>${r.hora ? `${horaTxt(r.hora)} · ` : ""}${atras ? "atrasado" : emDias(r.data_prevista)}</small>` : ""}</span>
        <button class="btn icone" data-editar="${r.id}" title="Editar" aria-label="Editar ${esc(r.titulo)}">✎</button>
      </li>`;
  }

  // Abre o formulário já no tipo certo, no último projeto usado (ou no primeiro ativo)
  function novoItem(tipo) {
    if (!estado.projetos.length) { toast("Crie um projeto primeiro."); return; }
    const ativo = estado.projetos.find((p) => p.status === "em_andamento" || p.status === "planejamento");
    const projeto_id = estado.projetos.some((p) => p.id === estado.ultimoProjeto) ? estado.ultimoProjeto : (ativo || estado.projetos[0]).id;
    editarRegistro({ projeto_id, ...novoRegistroDe(tipo) });
  }

  // Botão "+ Novo ▾": um só botão para tudo que se lança num projeto (o mesmo na Central e no projeto)
  const ITENS_NOVO = [["compra", "Compra"], ["servico", "Serviço"], ["despesa", "Despesa"], ["tarefa", "Tarefa"], ["lembrete", "Lembrete"], ["agendamento", "Agendamento"], ["etapa", "Etapa do cronograma"], ["nota", "Outro registro…"]];
  const novoRegistroDe = (tipo) => ({ tipo, ...(tipo === "lembrete" || tipo === "agendamento" ? { data_prevista: hojeISO() } : tipo === "etapa" ? { data_inicio: hojeISO() } : {}) });
  const menuNovo = (id, primario) => `
    <details class="menu-novo" id="${id}">
      <summary class="btn ${primario ? "primario" : ""}">+ Novo <span class="seta" aria-hidden="true">▾</span></summary>
      <div class="menu" role="menu">
        ${ITENS_NOVO.map(([t, n]) => `<button type="button" role="menuitem" data-novo="${t}"><i aria-hidden="true">${t === "nota" ? "＋" : TIPOS[t][1]}</i>${n}</button>`).join("")}
      </div>
    </details>`;
  function ligarMenuNovo(id, abrir) {
    const m = document.getElementById(id); if (!m) return;
    m.addEventListener("click", (e) => { const b = e.target.closest("[data-novo]"); if (b) { m.open = false; abrir(b.dataset.novo); } });
    m.addEventListener("toggle", () => { if (m.open) m.querySelector("[data-novo]").focus(); });
  }
  // fecha o menu aberto ao clicar fora ou apertar Esc
  document.addEventListener("click", (e) => document.querySelectorAll("details.menu-novo[open]").forEach((d) => { if (!d.contains(e.target)) d.open = false; }));
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    document.querySelectorAll("details.menu-novo[open]").forEach((d) => { d.open = false; d.querySelector("summary").focus(); });
  });

  // Editar, excluir, concluir e trocar status (usado no hub e na tela do projeto)
  function ligarAcoesRegistro() {
    const achar = (id) => estado.registros.find((r) => r.id === id);
    app.querySelectorAll("[data-editar]").forEach((b) => b.addEventListener("click", () => editarRegistro(achar(b.dataset.editar))));
    app.querySelectorAll("[data-anexo]").forEach((b) => b.addEventListener("click", () => {
      const [id, i] = b.dataset.anexo.split(":"); const a = anexosDe(achar(id) || {})[Number(i)];
      if (a) abrirAnexo(a);
    }));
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
        ${estado.comProcessos ? (nomeProcesso(p)
          ? `<div class="processo-card"><span class="rot">Processo atual</span><b>${esc(nomeProcesso(p))}</b>${p.processo_desde ? `<span class="desde">desde ${fmtDataCurta(p.processo_desde)}</span>` : ""}</div>`
          : `<div class="processo-card vazio"><span class="rot">Processo atual</span><b>não definido</b></div>`) : ""}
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

    // lembretes não fazem parte do andamento do projeto: ficam na coluna da direita, fora dos registros e dos prazos
    const ehLembrete = (r) => r.tipo === "lembrete";
    const base = s.regs.filter((r) => !ehLembrete(r));
    const lembretes = s.regs.filter(ehLembrete);
    const lembAbertos = lembretes.filter((r) => ABERTOS.includes(r.status)).sort(ordemPend);
    const lembFechados = lembretes.filter((r) => !ABERTOS.includes(r.status))
      .sort((a, b) => (b.updated_at || b.created_at || "").localeCompare(a.updated_at || a.created_at || ""));
    if (estado.filtroTipo === "lembrete") estado.filtroTipo = "todos";
    const baseAbertos = base.filter((r) => ABERTOS.includes(r.status)).length;
    const baseAtrasados = base.filter(atrasado).length;
    const proxBase = s.proximos.find((r) => !ehLembrete(r));

    const contTipo = Object.fromEntries(Object.keys(TIPOS).map((t) => [t, base.filter((r) => r.tipo === t).length]));
    const chipsTipo = [["todos", "Todos", base.length], ["abertos", "Abertos", base.filter((r) => ABERTOS.includes(r.status)).length],
      ...Object.entries(TIPOS).filter(([t]) => contTipo[t]).map(([t, [n]]) => [t, n, contTipo[t]])]
      .map(([k, n, c]) => `<button class="chip ${estado.filtroTipo === k ? "ativo" : ""}" data-tipo="${k}">${n}<span class="n">${c}</span></button>`).join("");

    const termo = estado.buscaReg.toLowerCase();
    const regs = base.filter((r) => {
      if (estado.filtroTipo === "abertos" ? !ABERTOS.includes(r.status) : estado.filtroTipo !== "todos" && r.tipo !== estado.filtroTipo) return false;
      return !termo || `${r.titulo} ${r.descricao || ""} ${r.observacao || ""} ${r.fornecedor || ""} ${JSON.stringify(r.dados || {})} ${anexosDe(r).map((a) => a.nome).join(" ")}`.toLowerCase().includes(termo);
    }).sort((a, b) => (b.data_evento || "").localeCompare(a.data_evento || "") || (b.created_at || "").localeCompare(a.created_at || ""));

    const custoPorTipo = TIPOS_CUSTO.map((t) => [t, s.regs.filter((r) => r.tipo === t && r.status !== "cancelado").reduce((a, r) => a + Number(r.valor || 0), 0)]);
    const prazos = [...base.filter(atrasado), ...s.proximos.filter((r) => !ehLembrete(r) && !atrasado(r))].slice(0, 8);
    const crono = dadosCrono(p);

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
          ${estado.comProcessos ? `
          <div class="processo-atual">
            <span class="rot">Processo atual</span>
            <select id="processo-projeto" aria-label="Processo atual">${opcoesProcesso(p.processo_id, true)}</select>
            ${p.processo_id && p.processo_desde ? `<span class="fraco">desde ${fmtData(p.processo_desde)}${diasAte(p.processo_desde) < 0 ? ` · ${emDias(p.processo_desde)}` : ""}</span>` : ""}
          </div>` : ""}
        </div>
        <div class="acoes">
          <button class="btn" id="editar-projeto">Editar projeto</button>
          ${menuNovo("novo-projeto-item", true)}
        </div>
      </div>
      ${p.descricao ? `<p class="descricao">${esc(p.descricao)}</p>` : ""}
      <section class="kpis">
        ${kpi("Custo lançado", moeda(s.custo), p.orcamento ? `${Math.round((s.custo / p.orcamento) * 100)}% do orçamento` : "sem orçamento definido", "var(--azul)")}
        ${kpi("Orçamento", moeda(p.orcamento), saldo == null ? "—" : `saldo ${moeda(saldo)}`, saldo != null && saldo < 0 ? "var(--vermelho)" : "var(--acento)")}
        ${kpi("Tarefas", `${s.tarefasOk}/${s.tarefas}`, `${baseAbertos} itens em aberto`, "var(--verde)")}
        ${kpi("Atrasados", baseAtrasados, proxBase ? `próximo: ${fmtDataCurta(proxBase.data_prevista)}` : "sem prazos futuros", baseAtrasados ? "var(--vermelho)" : "var(--amarelo)")}
      </section>
      ${estado.comCronograma ? (estado.cronoAberto ? cronoCompleto(p, crono) : cronoCompacto(p, crono)) : ""}
      <div class="colunas">
        <section class="painel painel-registros">
          <header>
            <h2>Registros</h2>
            <div class="chips">${chipsTipo}</div>
            <div class="dir"><input id="busca-reg" type="search" placeholder="Filtrar…" value="${esc(estado.buscaReg)}" style="width:180px;padding:6px 10px" /></div>
          </header>
          ${regs.length ? `
          <div class="tabela-wrap"><table>
            <thead><tr><th>Tipo</th><th>Descrição</th><th class="num">Valor</th><th>Data</th><th>Prazo</th><th>Status</th><th></th></tr></thead>
            <tbody>${regs.map(linhaRegistro).join("")}</tbody>
          </table></div>` : `<div class="vazio">Nenhum registro${base.length ? " neste filtro" : ". Mande uma mensagem pro agente no WhatsApp ou clique em “+ Novo”"}.</div>`}
        </section>
        <aside style="display:grid;gap:16px">
          <section class="painel painel-lembretes">
            <header><h2>🔔 Lembretes</h2><div class="dir"><button class="btn" id="lembrete-lateral">+ Lembrete</button></div></header>
            ${lembAbertos.length ? `<ul class="lista-pend">${lembAbertos.map((r) => itemPend(r, true)).join("")}</ul>`
              : `<div class="vazio">${lembretes.length ? "Nenhum lembrete em aberto." : "Nenhum lembrete neste projeto."}</div>`}
            ${lembFechados.length ? `
              ${estado.verLembretesOk ? `<ul class="lista-pend">${lembFechados.map((r) => itemPend(r, true)).join("")}</ul>` : ""}
              <button class="mais-itens" id="ver-lembretes-ok">${estado.verLembretesOk ? "Ocultar concluídos" : `Ver concluídos (${lembFechados.length})`}</button>` : ""}
          </section>
          <section class="painel painel-prazos">
            <header><h2>Prazos e pendências</h2></header>
            ${prazos.length ? `<ul class="lista-prazos">${prazos.map((r) => `
              <li><span class="d ${atrasado(r) ? "atrasada" : ""}">${r.data_prevista ? fmtDataCurta(r.data_prevista) : "—"}</span>
                <span><span class="reg-titulo">${esc(r.titulo)}</span><br><span class="em">${TIPOS[r.tipo]?.[0] || r.tipo} · ${atrasado(r) ? "ATRASADO" : emDias(r.data_prevista)}</span></span></li>`).join("")}</ul>`
              : `<div class="vazio">Nada pendente com prazo.</div>`}
          </section>
          <section class="painel painel-custos">
            <header><h2>Custos por categoria</h2></header>
            <div class="resumo-tipos">
              ${custoPorTipo.map(([t, v]) => `<div><span>${TIPOS[t][1]} ${TIPOS[t][0]}</span><b>${moeda(v)}</b></div>`).join("")}
              <div style="border-top:1px solid var(--linha);margin-top:4px;padding-top:10px"><span>Total</span><b>${moeda(s.custo)}</b></div>
            </div>
          </section>
        </aside>
      </div>`;

    $("#editar-projeto").onclick = () => editarProjeto(p);
    ligarMenuNovo("novo-projeto-item", (tipo) => editarRegistro({ projeto_id: p.id, ...novoRegistroDe(tipo) }));
    app.querySelectorAll("[data-tipo]").forEach((b) => b.addEventListener("click", () => { estado.filtroTipo = b.dataset.tipo; telaProjeto(id); }));
    $("#busca-reg").addEventListener("input", (e) => {
      estado.buscaReg = e.target.value; const pos = e.target.selectionStart;
      telaProjeto(id); const b = $("#busca-reg"); b.focus(); b.setSelectionRange(pos, pos);
    });
    $("#processo-projeto")?.addEventListener("change", async (e) => {
      const v = e.target.value;
      if (v === "__editar") { e.target.value = p.processo_id || ""; editarProcessos(); return; }
      if (v === "__novo") { e.target.value = p.processo_id || ""; novoProcesso(p); return; }
      await tentar(() => api.salvar("projetos", { id: p.id, processo_id: v || null }),
        v ? `Processo atual: ${estado.processos.find((x) => x.id === v)?.nome}` : "Processo removido");
    });
    $("#lembrete-lateral")?.addEventListener("click", () => editarRegistro({ projeto_id: p.id, tipo: "lembrete", data_prevista: hojeISO() }));
    $("#ver-lembretes-ok")?.addEventListener("click", () => { estado.verLembretesOk = !estado.verLembretesOk; telaProjeto(id); });
    ligarCrono(p, crono);
    ligarAcoesRegistro();
  }

  // ------------------------------------------------------------------
  // Cronograma do projeto (compacto na tela; completo ao clicar)
  // ------------------------------------------------------------------
  const DSEM = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
  const isoDe = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const somaDias = (iso, n) => { const d = parseData(iso); d.setDate(d.getDate() + n); return isoDe(d); };
  const entreDias = (a, b) => Math.round((parseData(b) - parseData(a)) / 864e5);
  const horaTxt = (h) => (h ? String(h).slice(0, 5) : "");
  const nomeMes = (iso) => parseData(iso).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  const ehEtapa = (r) => r.tipo === "etapa";
  // lembretes ficam fora do cronograma (não fazem parte do andamento da obra)
  const noCronograma = (r) => r.tipo !== "lembrete" && r.status !== "cancelado" && !!(r.data_prevista || r.data_inicio);
  const fimDe = (r) => r.data_prevista || r.data_inicio;
  const inicioDe = (r) => (r.data_inicio && (!r.data_prevista || r.data_inicio <= r.data_prevista) ? r.data_inicio : fimDe(r));
  // dias entre o prazo e a conclusão: positivo = concluiu atrasado, negativo = adiantado
  const desvioDias = (r) => (r.status === "concluido" && r.data_conclusao && r.data_prevista ? entreDias(r.data_prevista, r.data_conclusao) : null);
  function situacao(r) {
    if (r.status === "concluido") { const d = desvioDias(r); return d > 0 ? "c-atrasado" : d < 0 ? "c-adiantado" : "c-ok"; }
    if (atrasado(r)) return "c-atraso";
    if (r.status === "em_andamento" || (ehEtapa(r) && r.data_inicio && diasAte(r.data_inicio) <= 0)) return "c-andamento";
    return "c-previsto";
  }
  const SITUACAO = {
    "c-atraso": "Atrasado", "c-atrasado": "Concluído com atraso", "c-adiantado": "Concluído antes do prazo",
    "c-ok": "Concluído no prazo", "c-andamento": "Em andamento", "c-previsto": "Previsto",
  };
  const porPrazo = (a, b) => `${a.data_prevista || ""}${horaTxt(a.hora)}`.localeCompare(`${b.data_prevista || ""}${horaTxt(b.hora)}`);
  const dicaItem = (r) => [TIPOS[r.tipo]?.[0] || r.tipo, r.titulo,
    ehEtapa(r) && r.data_inicio ? `${fmtData(inicioDe(r))} → ${fmtData(fimDe(r))}` : `${fmtData(fimDe(r))}${r.hora ? ` ${horaTxt(r.hora)}` : ""}`,
    SITUACAO[situacao(r)]].join(" · ");

  function dadosCrono(p) {
    const itens = estado.registros.filter((r) => r.projeto_id === p.id && noCronograma(r));
    const etapas = itens.filter(ehEtapa).sort((a, b) => inicioDe(a).localeCompare(inicioDe(b)) || fimDe(a).localeCompare(fimDe(b)));
    // cada etapa ganha uma "faixa" (linha) para as barras ficarem alinhadas de um dia para o outro
    const fins = [], faixa = new Map();
    for (const e of etapas) {
      let i = fins.findIndex((f) => f < inicioDe(e));
      if (i < 0) { i = fins.length; fins.push(""); }
      fins[i] = fimDe(e); faixa.set(e.id, i);
    }
    return {
      itens, etapas, faixa, faixas: fins.length,
      atrasos: itens.filter(atrasado).sort(porPrazo),
      concluidosAtrasados: itens.filter((r) => desvioDias(r) > 0).sort((a, b) => desvioDias(b) - desvioDias(a)),
      adiantados: itens.filter((r) => desvioDias(r) < 0).sort((a, b) => desvioDias(a) - desvioDias(b)),
      prazos: itens.filter((r) => ABERTOS.includes(r.status) && r.tipo !== "agendamento" && r.data_prevista && diasAte(r.data_prevista) >= 0 && diasAte(r.data_prevista) <= 30).sort(porPrazo),
      agenda: itens.filter((r) => r.tipo === "agendamento" && ABERTOS.includes(r.status) && r.data_prevista && diasAte(r.data_prevista) >= 0).sort(porPrazo),
    };
  }
  const etapasNoDia = (c, iso) => c.etapas.filter((e) => inicioDe(e) <= iso && iso <= fimDe(e));
  const pontuaisNoDia = (c, iso) => c.itens.filter((r) => !ehEtapa(r) && fimDe(r) === iso).sort(porPrazo);
  const contador = (cls, n, texto) => `<span class="crono-conta ${cls} ${n ? "" : "zero"}"><b>${n}</b>${texto}</span>`;
  const contadores = (c) => [
    contador("c-atraso", c.atrasos.length, c.atrasos.length === 1 ? "atraso" : "atrasos"),
    contador("c-adiantado", c.adiantados.length, c.adiantados.length === 1 ? "adiantado" : "adiantados"),
    contador("c-prazo", c.prazos.filter((r) => diasAte(r.data_prevista) <= 7).length, "prazos em 7 dias"),
    contador("c-agenda", c.agenda.length, c.agenda.length === 1 ? "agendamento" : "agendamentos"),
  ].join("");

  // Versão compacta: as próximas duas semanas, contadores e o andamento das etapas
  function cronoCompacto(p, c) {
    const hoje = hojeISO();
    const dias = Array.from({ length: 14 }, (_, i) => somaDias(hoje, i - 2));
    const feitas = c.etapas.filter((e) => e.status === "concluido").length;
    const dia = (iso) => {
      const d = parseData(iso), ets = etapasNoDia(c, iso), pts = pontuaisNoDia(c, iso);
      const barras = Array.from({ length: Math.min(c.faixas, 3) }, (_, l) => {
        const e = ets.find((x) => c.faixa.get(x.id) === l);
        return e ? `<i class="fbarra ${situacao(e)} ${inicioDe(e) === iso ? "ini" : ""} ${fimDe(e) === iso ? "fim" : ""}" title="${esc(dicaItem(e))}"></i>` : `<i class="fbarra vazia"></i>`;
      }).join("");
      const pontos = pts.slice(0, 4).map((r) => `<i class="fponto ${situacao(r)}" title="${esc(dicaItem(r))}"></i>`).join("") + (pts.length > 4 ? `<small>+${pts.length - 4}</small>` : "");
      return `<div class="fdia ${iso === hoje ? "hoje" : ""} ${d.getDay() % 6 === 0 ? "fds" : ""} ${iso < hoje ? "passado" : ""}">
        <span class="fsem">${iso === hoje ? "hoje" : DSEM[d.getDay()]}</span><b>${d.getDate()}</b>
        <div class="fbarras">${barras}</div><div class="fpontos">${pontos}</div></div>`;
    };
    return `
      <section class="painel crono compacto" id="crono" tabindex="0" role="button" aria-expanded="false" aria-label="Abrir o cronograma completo">
        <header>
          <h2>📅 Cronograma</h2>
          <div class="crono-contas">${contadores(c)}</div>
          <div class="dir"><span class="btn">Abrir cronograma <span aria-hidden="true">▸</span></span></div>
        </header>
        <div class="faixa-dias">${dias.map(dia).join("")}</div>
        ${c.etapas.length ? `
        <div class="crono-andamento">
          <span>Etapas concluídas <b>${feitas}/${c.etapas.length}</b></span>
          <div class="barra"><i style="width:${Math.round((feitas / c.etapas.length) * 100)}%"></i></div>
          ${p.data_previsao ? `<span class="fraco">término previsto ${fmtData(p.data_previsao)}</span>` : ""}
        </div>` : `<div class="crono-dica">Nenhuma etapa no cronograma ainda. Abra o cronograma para criar etapas e agendamentos.</div>`}
      </section>`;
  }

  // Versão completa: calendário do mês ou linha do tempo + listas de atrasos, adiantamentos, prazos e agendamentos
  function cronoCompleto(p, c) {
    const mes = estado.cronoMes || `${hojeISO().slice(0, 7)}-01`;
    const vista = estado.cronoVista === "linha" ? "linha" : "mes";
    const item = (r, extra) => `<li><button type="button" class="cl-item" data-reg="${r.id}" title="${esc(dicaItem(r))}">
      <i class="cl-ponto ${situacao(r)}" aria-hidden="true"></i><span class="cl-t">${TIPOS[r.tipo]?.[1] || "•"} ${esc(r.titulo)}</span><small>${extra}</small></button></li>`;
    const bloco = (titulo, cls, lista, vazio, rodape = "") => `
      <section class="cl-bloco ${cls}"><h3>${titulo}<span class="n">${lista.length}</span></h3>
        ${lista.length ? `<ul>${lista.join("")}</ul>` : `<p class="cl-vazio">${vazio}</p>`}${rodape}</section>`;
    const atrasos = [
      ...c.atrasos.map((r) => item(r, `${r.data_prevista ? `${plural(-diasAte(r.data_prevista), "dia", "dias")} de atraso · prazo ${fmtDataCurta(r.data_prevista)}` : "marcado como atrasado"}`)),
      ...c.concluidosAtrasados.map((r) => item(r, `concluído ${plural(desvioDias(r), "dia", "dias")} depois do prazo`)),
    ];
    return `
      <section class="painel crono completo" id="crono">
        <header>
          <h2>📅 Cronograma</h2>
          <div class="chips" role="tablist">
            <button class="chip ${vista === "mes" ? "ativo" : ""}" data-crono-vista="mes" role="tab" aria-selected="${vista === "mes"}">Mês</button>
            <button class="chip ${vista === "linha" ? "ativo" : ""}" data-crono-vista="linha" role="tab" aria-selected="${vista === "linha"}">Linha do tempo</button>
          </div>
          ${vista === "mes" ? `
          <div class="crono-nav">
            <button class="btn icone" data-crono-mes="-1" aria-label="Mês anterior">‹</button>
            <b>${nomeMes(mes)}</b>
            <button class="btn icone" data-crono-mes="1" aria-label="Próximo mês">›</button>
            <button class="btn" data-crono-mes="0">Hoje</button>
          </div>` : ""}
          <div class="dir">
            <button class="btn primario" id="crono-agendar">+ Agendar</button>
            <button class="btn" id="crono-etapa">+ Etapa</button>
            <button class="btn" id="crono-fechar" aria-expanded="true">Recolher <span aria-hidden="true">▴</span></button>
          </div>
        </header>
        <div class="crono-corpo">
          <div class="crono-vista">${vista === "mes" ? gradeMes(c, mes) : linhaDoTempo(p, c)}
            <div class="crono-legenda">${Object.entries(SITUACAO).map(([k, n]) => `<span><i class="cl-ponto ${k}"></i>${n}</span>`).join("")}</div>
          </div>
          <aside class="crono-listas">
            ${bloco("Atrasos", "b-atraso", atrasos, "Nada atrasado. 👍")}
            ${bloco("Adiantamentos", "b-adiantado", c.adiantados.map((r) => item(r, `${plural(-desvioDias(r), "dia", "dias")} antes do prazo`)), "Nenhum item concluído antes do prazo.")}
            ${bloco("Próximos prazos (30 dias)", "b-prazo", c.prazos.map((r) => item(r, `${fmtDataCurta(r.data_prevista)} · ${emDias(r.data_prevista)}`)), "Nenhum prazo nos próximos 30 dias.")}
            ${bloco("Agendamentos", "b-agenda", c.agenda.map((r) => item(r, `${fmtDataCurta(r.data_prevista)}${r.hora ? ` às ${horaTxt(r.hora)}` : ""} · ${emDias(r.data_prevista)}`)), "Nada agendado.",
              `<button type="button" class="mais-itens" id="crono-agendar-2">+ Agendar</button>`)}
          </aside>
        </div>
      </section>`;
  }

  function gradeMes(c, mes) {
    const hoje = hojeISO(), primeiro = parseData(mes);
    const inicio = somaDias(mes, -primeiro.getDay());
    const diasNoMes = new Date(primeiro.getFullYear(), primeiro.getMonth() + 1, 0).getDate();
    const semanas = Math.ceil((primeiro.getDay() + diasNoMes) / 7);
    const faixas = Math.min(c.faixas, 3);
    const celula = (iso) => {
      const d = parseData(iso), ets = etapasNoDia(c, iso), pts = pontuaisNoDia(c, iso);
      const barras = Array.from({ length: faixas }, (_, l) => {
        const e = ets.find((x) => c.faixa.get(x.id) === l);
        if (!e) return `<span class="m-etapa vazia"></span>`;
        const ini = inicioDe(e) === iso, fim = fimDe(e) === iso;
        return `<button type="button" class="m-etapa ${situacao(e)} ${ini ? "ini" : ""} ${fim ? "fim" : ""}" data-reg="${e.id}" title="${esc(dicaItem(e))}">${ini || d.getDay() === 0 ? esc(e.titulo) : "&nbsp;"}</button>`;
      }).join("");
      const mais = ets.filter((e) => c.faixa.get(e.id) >= 3).length + Math.max(0, pts.length - 3);
      const itens = pts.slice(0, 3).map((r) => `<button type="button" class="m-item ${situacao(r)}" data-reg="${r.id}" title="${esc(dicaItem(r))}">
        <i aria-hidden="true">${TIPOS[r.tipo]?.[1] || "•"}</i>${r.hora ? `<b>${horaTxt(r.hora)}</b>` : ""}<span>${esc(r.titulo)}</span></button>`).join("");
      return `<div class="m-dia ${iso.slice(0, 7) !== mes.slice(0, 7) ? "fora" : ""} ${iso === hoje ? "hoje" : ""} ${d.getDay() % 6 === 0 ? "fds" : ""}" data-dia="${iso}">
        <div class="m-num"><span>${d.getDate()}</span><button type="button" class="m-add" data-agendar="${iso}" title="Agendar em ${fmtData(iso)}" aria-label="Agendar em ${fmtData(iso)}">+</button></div>
        ${barras}${itens}${mais ? `<button type="button" class="m-mais" data-dia-ver="${iso}">+${mais} mais</button>` : ""}
      </div>`;
    };
    return `<div class="mes-grade">
      ${DSEM.map((s) => `<div class="m-sem">${s}</div>`).join("")}
      ${Array.from({ length: semanas * 7 }, (_, k) => celula(somaDias(inicio, k))).join("")}
    </div>`;
  }

  function linhaDoTempo(p, c) {
    if (!c.itens.length) return `<div class="vazio">Nada no cronograma ainda. Crie etapas (início e término) e agendamentos com os botões acima.</div>`;
    const hoje = hojeISO();
    const datas = [p.data_inicio, p.data_previsao, hoje, ...c.itens.flatMap((r) => [inicioDe(r), fimDe(r), r.data_conclusao])].filter(Boolean).sort();
    const ini = somaDias(datas[0], -3), fim = somaDias(datas[datas.length - 1], 5);
    const nd = entreDias(ini, fim) + 1;
    const px = nd > 150 ? 12 : nd > 70 ? 18 : 26;
    const x = (iso) => entreDias(ini, iso) * px;
    const larg = nd * px;
    const dias = Array.from({ length: nd }, (_, i) => somaDias(ini, i));
    const meses = [];
    dias.forEach((iso, i) => { if (i === 0 || iso.endsWith("-01")) meses.push([iso, i]); });
    const cab = `
      <div class="g-linha g-cab"><div class="g-rot">&nbsp;</div><div class="g-trilha" style="width:${larg}px">
        ${meses.map(([iso, i], k) => `<span class="g-mes" style="left:${i * px}px;width:${((meses[k + 1]?.[1] ?? nd) - i) * px}px">${nomeMes(iso)}</span>`).join("")}
      </div></div>
      <div class="g-linha g-cab dias"><div class="g-rot">&nbsp;</div><div class="g-trilha" style="width:${larg}px">
        ${dias.map((iso, i) => (px >= 18 || parseData(iso).getDay() === 1)
          ? `<span class="g-d ${iso === hoje ? "hoje" : ""} ${parseData(iso).getDay() % 6 === 0 ? "fds" : ""}" style="left:${i * px}px;width:${px}px">${parseData(iso).getDate()}</span>` : "").join("")}
      </div></div>`;
    const rotulo = (r) => `<div class="g-rot"><button type="button" class="g-nome" data-reg="${r.id}" title="${esc(dicaItem(r))}">
      <i class="cl-ponto ${situacao(r)}"></i><span>${TIPOS[r.tipo]?.[1] || "•"} ${esc(r.titulo)}</span></button></div>`;
    const linhaEtapa = (e) => {
      const a = inicioDe(e), b = fimDe(e), sit = situacao(e);
      const atraso = sit === "c-atraso" && b < hoje ? `<span class="g-atraso" style="left:${x(b) + px}px;width:${entreDias(b, hoje) * px}px" title="${plural(entreDias(b, hoje), "dia", "dias")} de atraso"></span>` : "";
      const real = e.data_conclusao && e.data_conclusao !== b ? `<span class="g-real" style="left:${x(e.data_conclusao)}px;width:${px}px" title="Concluída em ${fmtData(e.data_conclusao)}">✓</span>` : "";
      return `<div class="g-linha">${rotulo(e)}<div class="g-trilha" style="width:${larg}px;background-size:${px}px 100%">
        <button type="button" class="g-barra ${sit}" data-reg="${e.id}" style="left:${x(a)}px;width:${(entreDias(a, b) + 1) * px}px" title="${esc(dicaItem(e))}">${esc(e.titulo)}</button>${atraso}${real}
      </div></div>`;
    };
    const linhaMarco = (r) => `<div class="g-linha">${rotulo(r)}<div class="g-trilha" style="width:${larg}px;background-size:${px}px 100%">
        <button type="button" class="g-marco ${situacao(r)} ${r.tipo === "agendamento" ? "agenda" : ""}" data-reg="${r.id}" style="left:${x(fimDe(r)) + px / 2}px" title="${esc(dicaItem(r))}" aria-label="${esc(dicaItem(r))}"></button>
        <span class="g-marco-rot" style="left:${x(fimDe(r)) + px / 2 + 12}px">${fmtDataCurta(fimDe(r))}${r.hora ? ` ${horaTxt(r.hora)}` : ""}</span>
      </div></div>`;
    const pontuais = c.itens.filter((r) => !ehEtapa(r)).sort(porPrazo);
    const linhaVert = (iso, cls, txt) => (iso && iso >= ini && iso <= fim ? `<span class="g-vert ${cls}" style="left:calc(var(--g-rot) + ${x(iso) + px / 2}px)" title="${txt}"></span>` : "");
    return `<div class="gantt" id="gantt" data-hoje="${x(hoje)}">
      <div class="g-interno" style="width:calc(var(--g-rot) + ${larg}px)">
        ${cab}
        ${c.etapas.length ? `<div class="g-secao">Etapas</div>${c.etapas.map(linhaEtapa).join("")}` : ""}
        ${pontuais.length ? `<div class="g-secao">Prazos e agendamentos</div>${pontuais.map(linhaMarco).join("")}` : ""}
        ${linhaVert(hoje, "hoje", "Hoje")}${linhaVert(p.data_inicio, "marco-proj", "Início do projeto")}${linhaVert(p.data_previsao, "marco-proj", "Término previsto do projeto")}
      </div>
    </div>`;
  }

  // Dia com muitos itens: lista tudo e permite agendar
  function verDia(c, iso, projeto_id) {
    const itens = [...etapasNoDia(c, iso), ...pontuaisNoDia(c, iso)];
    abrirModal(`Dia ${fmtData(iso)}`, `
      <ul class="lista-dia cheio">${itens.map((r) => `<li><button type="button" class="cl-item" data-reg-dia="${r.id}">
        <i class="cl-ponto ${situacao(r)}"></i><span class="cl-t">${TIPOS[r.tipo]?.[1] || "•"} ${esc(r.titulo)}</span><small>${r.hora ? horaTxt(r.hora) + " · " : ""}${SITUACAO[situacao(r)]}</small></button></li>`).join("")}</ul>`,
      () => { editarRegistro({ projeto_id, tipo: "agendamento", data_prevista: iso }); return false; },
      { botao: "+ Agendar neste dia" });
    $("#modal-corpo").querySelectorAll("[data-reg-dia]").forEach((b) => b.addEventListener("click", () =>
      editarRegistro(estado.registros.find((r) => r.id === b.dataset.regDia))));
  }

  function ligarCrono(p, c) {
    const el = $("#crono"); if (!el) return;
    const redesenhar = () => telaProjeto(p.id);
    if (!estado.cronoAberto) {
      const abrir = () => { estado.cronoAberto = true; redesenhar(); $("#crono")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); };
      el.addEventListener("click", abrir);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); abrir(); } });
      return;
    }
    const agendar = (data_prevista = hojeISO()) => editarRegistro({ projeto_id: p.id, tipo: "agendamento", data_prevista });
    $("#crono-fechar").onclick = () => { estado.cronoAberto = false; redesenhar(); };
    $("#crono-agendar").onclick = () => agendar();
    $("#crono-agendar-2").onclick = () => agendar();
    $("#crono-etapa").onclick = () => editarRegistro({ projeto_id: p.id, tipo: "etapa", data_inicio: hojeISO() });
    el.querySelectorAll("[data-crono-vista]").forEach((b) => b.addEventListener("click", () => { estado.cronoVista = b.dataset.cronoVista; redesenhar(); }));
    el.querySelectorAll("[data-crono-mes]").forEach((b) => b.addEventListener("click", () => {
      const n = Number(b.dataset.cronoMes), atual = parseData(estado.cronoMes || `${hojeISO().slice(0, 7)}-01`);
      estado.cronoMes = n ? isoDe(new Date(atual.getFullYear(), atual.getMonth() + n, 1)) : null;
      redesenhar();
    }));
    el.addEventListener("click", (e) => {
      const reg = e.target.closest("[data-reg]"), add = e.target.closest("[data-agendar]"), ver = e.target.closest("[data-dia-ver]");
      if (reg) editarRegistro(estado.registros.find((r) => r.id === reg.dataset.reg));
      else if (add) agendar(add.dataset.agendar);
      else if (ver) verDia(c, ver.dataset.diaVer, p.id);
    });
    // linha do tempo começa mostrando o dia de hoje
    const g = $("#gantt");
    if (g) g.scrollLeft = Math.max(0, Number(g.dataset.hoje) - g.clientWidth / 3);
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
        ${anexosDe(r).length ? `<div class="anexos">${anexosDe(r).map((a, i) => botaoAnexo(a, `${r.id}:${i}`)).join("")}</div>` : ""}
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

  // opcoes: botao = texto do botão de confirmar (padrão "Salvar"); perigo = botão vermelho
  function abrirModal(titulo, html, aoSalvar, opcoes = {}) {
    $("#modal-titulo").textContent = titulo;
    $("#modal-corpo").innerHTML = html;
    const form = $("#modal-form"), enviar = form.querySelector('button[type="submit"]');
    enviar.textContent = opcoes.botao || "Salvar";
    enviar.classList.toggle("primario", !opcoes.perigo);
    enviar.classList.toggle("perigo-cheio", !!opcoes.perigo);
    form.onsubmit = async (e) => {
      e.preventDefault();
      const ok = await aoSalvar(new FormData(form));
      if (ok !== false) modal.close();
    };
    if (!modal.open) modal.showModal();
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
      ${estado.comProcessos ? `
      ${campo("Processo atual", `<select name="processo_id">${opcoesProcesso(p.processo_id, false)}</select>`, true)}
      ${campo("Nome do novo processo", inp("processo_novo", "", "text", 'placeholder="Ex: Aguardando vistoria da prefeitura"'), true, "so-novo-proc")}` : ""}
      ${campo("Início", inp("data_inicio", p.data_inicio, "date"))}
      ${campo("Previsão de conclusão", inp("data_previsao", p.data_previsao, "date"))}
      ${campo("Orçamento (R$)", inp("orcamento", numTexto(p.orcamento), "text", 'inputmode="decimal" placeholder="0,00"'))}
      <span></span>
      ${campo("Descrição", txt("descricao", p.descricao), true)}
      ${p.id ? `
      <div class="zona-perigo cheio">
        <div><b>Excluir projeto</b><span>Apaga o projeto e todos os registros dele. Não dá para desfazer.</span></div>
        <button type="button" class="btn perigo" id="excluir-projeto">Excluir projeto…</button>
      </div>` : ""}`,
      async (f) => tentar(async () => {
        let processo = {};
        if (estado.comProcessos) {
          let id = f.get("processo_id");
          if (id === "__novo") { const n = vazioNulo(f.get("processo_novo")); id = n ? await garantirProcesso(n) : p.processo_id; }
          processo = { processo_id: id || null };
        }
        return api.salvar("projetos", {
          ...(p.id ? { id: p.id } : {}),
          nome: f.get("nome").trim(), cliente: vazioNulo(f.get("cliente")), status: f.get("status"), ...processo,
          data_inicio: vazioNulo(f.get("data_inicio")), data_previsao: vazioNulo(f.get("data_previsao")),
          orcamento: numero(f.get("orcamento")), descricao: vazioNulo(f.get("descricao")),
        });
      }, p.id ? "Projeto atualizado" : "Projeto criado"));
    $("#excluir-projeto")?.addEventListener("click", () => excluirProjeto(p));
    // "Outro…" mostra o campo para digitar o processo novo
    const selProc = $('#modal-corpo select[name="processo_id"]'), campoNovo = $("#modal-corpo .so-novo-proc");
    if (selProc) {
      const ver = () => { campoNovo.style.display = selProc.value === "__novo" ? "" : "none"; };
      selProc.addEventListener("change", () => { ver(); if (selProc.value === "__novo") campoNovo.querySelector("input").focus(); });
      ver();
    }
  }

  // Exclusão do projeto: só depois de digitar o nome dele
  function excluirProjeto(p) {
    const n = estado.registros.filter((r) => r.projeto_id === p.id).length;
    const normal = (v) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
    abrirModal("Excluir projeto", `
      <p class="aviso-perigo cheio">Isso apaga <b>${esc(p.nome)}</b> e ${n ? `os <b>${n} registro${n > 1 ? "s" : ""}</b> dele (compras, tarefas, lembretes…)` : "o projeto inteiro"}. Não dá para desfazer.</p>
      ${campo(`Para confirmar, digite o nome do projeto: <b class="nome-confirma">${esc(p.nome)}</b>`, inp("confirma", "", "text", 'autocomplete="off" spellcheck="false"'), true)}`,
      async (f) => {
        if (normal(f.get("confirma")) !== normal(p.nome)) { toast("O nome digitado não confere."); return false; }
        const ok = await tentar(() => api.excluir("projetos", p.id), "Projeto excluído");
        if (ok) location.hash = "#/";
        return ok;
      }, { botao: "Excluir definitivamente", perigo: true });
  }

  // Processo novo direto da tela do projeto: entra na lista e vira o processo atual
  function novoProcesso(p) {
    abrirModal("Novo processo", `
      ${campo("Nome do processo *", inp("nome", "", "text", 'required placeholder="Ex: Aguardando vistoria da prefeitura"'), true)}
      <p class="nota-modal cheio">Ele entra na lista de processos e passa a ser o processo atual de <b>${esc(p.nome)}</b>.</p>`,
      async (f) => {
        const nome = f.get("nome").trim();
        return tentar(async () => api.salvar("projetos", { id: p.id, processo_id: await garantirProcesso(nome) }), `Processo atual: ${nome}`);
      });
  }

  // Lista de processos: renomear, reordenar, excluir e adicionar
  function editarProcessos() {
    const usos = (id) => estado.projetos.filter((p) => p.processo_id === id).length;
    const linha = (x) => {
      const n = x.id ? usos(x.id) : 0;
      return `<li data-id="${x.id || ""}" data-usos="${n}">
        <input value="${esc(x.nome)}" aria-label="Nome do processo" />
        <span class="usos">${n ? `${n} projeto${n > 1 ? "s" : ""}` : ""}</span>
        <button type="button" class="btn icone" data-mover="-1" title="Subir" aria-label="Subir">↑</button>
        <button type="button" class="btn icone" data-mover="1" title="Descer" aria-label="Descer">↓</button>
        <button type="button" class="btn icone" data-tirar title="Excluir" aria-label="Excluir">🗑</button>
      </li>`;
    };
    const removidos = [];
    abrirModal("Processos", `
      <p class="nota-modal cheio">Etapas que um projeto pode ter. Renomeie direto no campo, mude a ordem com as setas e adicione o que aparecer de diferente. Renomear não muda a data de entrada dos projetos no processo.</p>
      <ul class="lista-proc cheio" id="lista-proc">${estado.processos.map(linha).join("")}</ul>
      <div class="add-proc cheio">
        <input id="novo-proc" placeholder="Novo processo, ex: Aguardando vistoria da prefeitura" aria-label="Novo processo" />
        <button type="button" class="btn" id="add-proc">+ Adicionar</button>
      </div>`,
      async () => {
        const linhas = [...$("#lista-proc").children];
        const nomes = linhas.map((li) => li.querySelector("input").value.trim());
        if (nomes.some((n) => !n)) { toast("Dê um nome a todos os processos (ou exclua o que estiver vazio)."); return false; }
        const rep = nomes.find((n, i) => nomes.findIndex((m) => m.toLowerCase() === n.toLowerCase()) !== i);
        if (rep) { toast(`"${rep}" aparece duas vezes na lista.`); return false; }
        return tentar(async () => {
          for (const id of removidos) await api.excluir("processos", id);
          for (const [i, li] of linhas.entries()) {
            const id = li.dataset.id, nome = nomes[i], ordem = (i + 1) * 10;
            const antes = estado.processos.find((x) => x.id === id);
            if (!id) await api.salvar("processos", { nome, ordem });
            else if (antes && (antes.nome !== nome || antes.ordem !== ordem)) await api.salvar("processos", { id, nome, ordem });
          }
        }, "Lista de processos salva");
      });
    const lista = $("#lista-proc"), novo = $("#novo-proc");
    lista.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      const li = b.closest("li");
      if (b.dataset.mover) {
        const viz = b.dataset.mover === "-1" ? li.previousElementSibling : li.nextElementSibling;
        if (viz) (b.dataset.mover === "-1" ? viz.before(li) : viz.after(li));
        b.focus();
      } else if ("tirar" in b.dataset) {
        const n = Number(li.dataset.usos), nome = li.querySelector("input").value.trim();
        if (n && !confirm(`"${nome}" é o processo atual de ${n} projeto${n > 1 ? "s" : ""}. Eles vão ficar sem processo definido. Excluir mesmo assim?`)) return;
        if (li.dataset.id) removidos.push(li.dataset.id);
        li.remove();
      }
    });
    const adicionar = () => {
      const nome = novo.value.trim(); if (!nome) { novo.focus(); return; }
      lista.insertAdjacentHTML("beforeend", linha({ nome }));
      novo.value = ""; novo.focus();
    };
    $("#add-proc").onclick = adicionar;
    novo.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); adicionar(); } });
  }

  function editarRegistro(r = {}) {
    const dadosTxt = Object.entries(r.dados || {}).map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`).join("\n");
    const projetos = Object.fromEntries(estado.projetos.map((p) => [p.id, p.nome]));
    const tipo = r.tipo || "compra";
    const titulos = {
      tarefa: ["Nova tarefa", "Editar tarefa"], lembrete: ["Novo lembrete", "Editar lembrete"],
      etapa: ["Nova etapa do cronograma", "Editar etapa"], agendamento: ["Novo agendamento", "Editar agendamento"],
    };
    const [tNovo, tEditar] = titulos[tipo] || ["Novo registro", "Editar registro"];
    const rotPrazo = (t) => ({ lembrete: "Lembrar em", tarefa: "Prazo", etapa: "Término previsto", agendamento: "Data" }[t] || "Prazo / previsão de entrega");
    const exemplo = {
      tarefa: "Ex: Emitir ART de execução", lembrete: "Ex: Cobrar NF do fornecedor",
      etapa: "Ex: Montagem dos containers", agendamento: "Ex: Visita técnica com o cliente",
    }[tipo] || "Ex: Compra de cabeamento";
    abrirModal(r.id ? tEditar : tNovo, `
      ${campo("Projeto", sel("projeto_id", projetos, r.projeto_id), true)}
      ${campo("Título *", inp("titulo", r.titulo, "text", `required placeholder="${exemplo}"`), true)}
      ${campo("Tipo", sel("tipo", TIPOS, tipo))}
      ${campo("Etiqueta", sel("etiqueta", { "": "Normal", ...ETIQUETAS }, r.etiqueta || ""))}
      ${campo("Início", inp("data_inicio", r.data_inicio, "date"), false, "so-etapa")}
      ${campo(`<span id="rot-prazo">${rotPrazo(tipo)}</span>`, inp("data_prevista", r.data_prevista, "date"))}
      ${campo("Hora", inp("hora", horaTxt(r.hora), "time"), false, "so-agendamento")}
      ${campo("Status", sel("status", STATUS_REG, r.status || "pendente"))}
      ${campo("Concluído em", inp("data_conclusao", r.data_conclusao, "date"), false, "so-concluido")}
      ${campo("Valor (R$)", inp("valor", numTexto(r.valor), "text", 'inputmode="decimal" placeholder="0,00"'), false, "so-lancamento")}
      ${campo("Fornecedor", inp("fornecedor", r.fornecedor), false, "so-lancamento")}
      ${campo("Data do lançamento", inp("data_evento", r.data_evento || hojeISO(), "date"), false, "so-lancamento")}
      <span class="so-lancamento"></span>
      ${campo("Descrição", txt("descricao", r.descricao), true)}
      ${campo("Observação", `<textarea name="observacao" placeholder="Anotações, combinados, pendências…">${esc(r.observacao ?? "")}</textarea>`, true)}
      ${campo("Campos extras (um por linha, “chave: valor”)", `<textarea name="dados" placeholder="quantidade: 2.000 m\nNF: 12345">${esc(dadosTxt)}</textarea>`, true, "so-lancamento")}
      <div class="campo cheio bloco-anexos">
        <span>Anexos</span>
        <ul class="lista-anexos" id="lista-anexos"></ul>
        <label class="btn anexar">📎 Anexar arquivos<input type="file" id="arquivos" multiple /></label>
      </div>`,
      async (f) => {
        const dados = {};
        String(f.get("dados") || "").split("\n").forEach((l) => {
          const i = l.indexOf(":"); if (i > 0) dados[l.slice(0, i).trim()] = l.slice(i + 1).trim();
        });
        const etiqueta = vazioNulo(f.get("etiqueta"));
        const observacao = vazioNulo(f.get("observacao"));
        estado.ultimoProjeto = f.get("projeto_id");
        const tipoSalvo = f.get("tipo");
        // cronograma: início só nas etapas, hora só nos agendamentos; só envia o que tem valor (ou tinha)
        const cron = {
          data_inicio: tipoSalvo === "etapa" ? vazioNulo(f.get("data_inicio")) : null,
          hora: tipoSalvo === "agendamento" ? vazioNulo(f.get("hora")) : null,
          data_conclusao: f.get("status") === "concluido" ? vazioNulo(f.get("data_conclusao")) : null,
        };
        if (cron.data_inicio && f.get("data_prevista") && cron.data_inicio > f.get("data_prevista")) {
          toast("O início da etapa está depois do término previsto."); return false;
        }
        const extrasCrono = Object.fromEntries(Object.entries(cron).filter(([k, v]) => v != null || r[k] != null));
        // arquivos: os que saíram da lista são apagados depois de salvar; os novos sobem antes
        const removidos = anexosDe(r).filter((a) => !mantidos.includes(a)).map((a) => a.caminho);
        return tentar(async () => {
          const enviados = [];
          for (const arq of novos) enviados.push(await api.enviarArquivo(arq));
          try {
            await salvarRegistro(enviados.length || removidos.length ? { anexos: [...mantidos, ...enviados] } : {});
          } catch (e) {
            await api.apagarArquivos(enviados.map((a) => a.caminho)); throw e;
          }
          await api.apagarArquivos(removidos);
        }, r.id ? "Alterações salvas" : `Adicionado: ${f.get("titulo").trim()}`);

        function salvarRegistro(extra) { return api.salvar("registros", {
          ...(r.id ? { id: r.id } : { origem: "hud" }),
          projeto_id: f.get("projeto_id"), tipo: tipoSalvo, status: f.get("status"),
          titulo: f.get("titulo").trim(), valor: numero(f.get("valor")), fornecedor: vazioNulo(f.get("fornecedor")),
          data_evento: vazioNulo(f.get("data_evento")) || hojeISO(), data_prevista: vazioNulo(f.get("data_prevista")),
          descricao: vazioNulo(f.get("descricao")), dados,
          // só envia a etiqueta quando usada (funciona mesmo antes de rodar a atualização do banco)
          ...(etiqueta || r.etiqueta ? { etiqueta } : {}),
          ...(observacao || r.observacao ? { observacao } : {}),
          ...extrasCrono,
          ...extra,
        }); }
      });
    // lista de anexos do formulário: os que já estão no registro + os escolhidos agora
    const mantidos = [...anexosDe(r)], novos = [];
    const listaAnexos = $("#lista-anexos");
    const desenharAnexos = () => {
      listaAnexos.innerHTML = [
        ...mantidos.map((a, i) => `<li>${botaoAnexo(a, `m:${i}`)}<small>${tamanhoArq(a.tamanho)}</small><button type="button" class="btn icone" data-tirar-anexo="m:${i}" title="Remover" aria-label="Remover ${esc(a.nome)}">×</button></li>`),
        ...novos.map((f, i) => `<li class="novo"><span class="anexo"><i aria-hidden="true">${iconeArq(f.type)}</i><span>${esc(f.name)}</span></span><small>${tamanhoArq(f.size)} · novo</small><button type="button" class="btn icone" data-tirar-anexo="n:${i}" title="Remover" aria-label="Remover ${esc(f.name)}">×</button></li>`),
      ].join("") || `<li class="vazio-anexos">Nenhum arquivo.</li>`;
    };
    desenharAnexos();
    listaAnexos.addEventListener("click", (e) => {
      const tirar = e.target.closest("[data-tirar-anexo]"), abrir = e.target.closest("[data-anexo]");
      if (tirar) { const [q, i] = tirar.dataset.tirarAnexo.split(":"); (q === "m" ? mantidos : novos).splice(Number(i), 1); desenharAnexos(); }
      else if (abrir) abrirAnexo(mantidos[Number(abrir.dataset.anexo.split(":")[1])]);
    });
    $("#arquivos").addEventListener("change", (e) => {
      for (const arq of e.target.files) {
        if (arq.size > LIMITE_ARQUIVO) toast(`"${arq.name}" passa de 50 MB, o limite para anexos.`); else novos.push(arq);
      }
      e.target.value = ""; desenharAnexos();
    });
    const corpo = $("#modal-corpo");
    corpo.dataset.tipo = tipo;
    corpo.dataset.status = r.status || "pendente";
    corpo.querySelector('select[name="tipo"]').addEventListener("change", (e) => {
      corpo.dataset.tipo = e.target.value; $("#rot-prazo").textContent = rotPrazo(e.target.value);
    });
    // "Concluído em" aparece ao marcar como concluído, já com a data de hoje
    corpo.querySelector('select[name="status"]').addEventListener("change", (e) => {
      corpo.dataset.status = e.target.value;
      const dc = corpo.querySelector('input[name="data_conclusao"]');
      if (e.target.value === "concluido" && !dc.value) dc.value = hojeISO();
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
    if (rota !== rotaAtual) { estado.filtroTipo = "todos"; estado.buscaReg = ""; estado.cronoAberto = false; estado.cronoMes = null; rotaAtual = rota; window.scrollTo(0, 0); }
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
      .on("postgres_changes", { event: "*", schema: "public", table: "processos" }, () => { clearTimeout(t); t = setTimeout(recarregar, 400); })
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

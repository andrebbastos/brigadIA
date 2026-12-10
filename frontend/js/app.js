/* =========================================================================
   BrigadIA — frontend (HTML + CSS + JavaScript puro, sem frameworks)
   ========================================================================= */

// Link da API do backend publicada no Render. Troque pela URL do SEU serviço depois do deploy.
const API_URL = "https://brigadia-api.onrender.com";

// Backend rodando no seu computador (uv run python app.py).
const API_LOCAL = "http://127.0.0.1:5000";

// Qual backend usar, conforme de onde o site foi aberto:
//  - Live Server, localhost ou arquivo no PC  -> backend local
//  - endereço do próprio Render (o backend também entrega o site) -> o mesmo endereço
//  - GitHub Pages ou outro site               -> API_URL
const API = /^(localhost|127\.0\.0\.1|\[::1\]|)$/.test(location.hostname) ? API_LOCAL
  : location.hostname.endsWith(".onrender.com") ? location.origin
  : API_URL;

(function () {
  "use strict";

  /* =======================================================================
     1. ESTADO E UTILITÁRIOS
     ======================================================================= */
  const CHAVES = { token: "brigadia.token", tema: "brigadia.tema", som: "brigadia.som", ajudaVista: "brigadia.ajuda." };
  const MAX_CARACTERES = 2000;
  const SUGESTOES = [
    ["Classes de incêndio", "Quais são as classes de incêndio e qual extintor usar em cada uma?"],
    ["Uso do extintor", "Como usar um extintor de incêndio corretamente, passo a passo?"],
    ["Abandono de área", "O que fazer quando o alarme de incêndio tocar?"],
    ["Primeiros socorros", "Como agir com uma vítima de queimadura até o socorro chegar?"],
  ];

  const estado = {
    token: lerLocal(CHAVES.token, ""),
    usuario: null,
    chats: [],
    chatAtual: null,        // id do chat aberto (null = chat novo ainda não salvo)
    cache: {},              // mensagens já carregadas por chat
    enviando: false,
    visao: 0,               // muda a cada troca de chat: evita desenhar resposta no chat errado
    allowSignup: true,
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icone = (nome) => `<svg><use href="#${nome}"/></svg>`;

  function lerLocal(chave, padrao) { try { const v = localStorage.getItem(chave); return v === null ? padrao : v; } catch { return padrao; } }
  function gravarLocal(chave, valor) { try { if (valor === null) localStorage.removeItem(chave); else localStorage.setItem(chave, valor); } catch { /* navegação privada */ } }

  let timerToast;
  function toast(texto, erro = false) {
    const t = $("toast");
    t.textContent = texto;
    t.classList.toggle("erro", erro);
    t.classList.add("mostrar");
    clearTimeout(timerToast);
    timerToast = setTimeout(() => t.classList.remove("mostrar"), 3200);
  }

  /* =======================================================================
     2. SONS (gerados pelo navegador com Web Audio, sem arquivos)
     ======================================================================= */
  const Som = {
    ctx: null,
    ligado: lerLocal(CHAVES.som, "1") === "1",
    notas: {
      clique: [[640, 0.035, "triangle", 0.05]],
      enviar: [[520, 0.06, "sine", 0.08], [780, 0.09, "sine", 0.08]],
      resposta: [[660, 0.09, "sine", 0.07], [990, 0.14, "sine", 0.06]],
      erro: [[240, 0.12, "sawtooth", 0.05], [180, 0.18, "sawtooth", 0.05]],
      abrir: [[480, 0.05, "triangle", 0.05], [720, 0.07, "triangle", 0.05]],
    },
    tocar(tipo) {
      if (!this.ligado) return;
      try {
        this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
        let t = this.ctx.currentTime;
        for (const [freq, dur, onda, vol] of this.notas[tipo] || []) {
          const osc = this.ctx.createOscillator(), ganho = this.ctx.createGain();
          osc.type = onda; osc.frequency.value = freq;
          ganho.gain.setValueAtTime(0.0001, t);
          ganho.gain.exponentialRampToValueAtTime(vol, t + 0.01);
          ganho.gain.exponentialRampToValueAtTime(0.0001, t + dur);
          osc.connect(ganho).connect(this.ctx.destination);
          osc.start(t); osc.stop(t + dur + 0.02);
          t += dur * 0.8;
        }
      } catch { /* navegador sem áudio */ }
    },
    alternar() {
      this.ligado = !this.ligado;
      gravarLocal(CHAVES.som, this.ligado ? "1" : "0");
      atualizarBotaoSom();
      if (this.ligado) this.tocar("abrir");
    },
  };
  function atualizarBotaoSom() {
    const b = $("btn-som");
    b.innerHTML = icone(Som.ligado ? "i-som" : "i-mudo");
    b.setAttribute("aria-label", Som.ligado ? "Desligar sons" : "Ligar sons");
    b.title = Som.ligado ? "Sons ligados" : "Sons desligados";
  }

  // Clique em qualquer botão: som curto + efeito de ondulação
  document.addEventListener("pointerdown", (e) => {
    const b = e.target.closest(".btn, .icone-btn, .btn-enviar, .sugestao, .item-chat, .abas button");
    if (!b || b.disabled) return;
    if (!b.matches(".btn-enviar, .sugestao")) Som.tocar("clique");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const r = b.getBoundingClientRect(), tam = Math.max(r.width, r.height);
    const onda = document.createElement("span");
    onda.className = "onda";
    onda.style.cssText = `width:${tam}px;height:${tam}px;left:${e.clientX - r.left - tam / 2}px;top:${e.clientY - r.top - tam / 2}px`;
    if (getComputedStyle(b).position === "static") b.style.position = "relative";
    b.style.overflow = "hidden";
    b.appendChild(onda);
    setTimeout(() => onda.remove(), 560);
  });

  /* =======================================================================
     3. TEMA CLARO / ESCURO (começa seguindo o sistema)
     ======================================================================= */
  const midiaEscura = matchMedia("(prefers-color-scheme: dark)");
  const temaAtual = () => document.documentElement.dataset.tema || (midiaEscura.matches ? "escuro" : "claro");
  function aplicarTema(tema) {
    if (tema === "claro" || tema === "escuro") document.documentElement.dataset.tema = tema;
    else delete document.documentElement.dataset.tema;
    const escuro = temaAtual() === "escuro";
    document.querySelectorAll("[data-tema]").forEach((b) => {
      if (b === document.documentElement) return;
      b.innerHTML = icone(escuro ? "i-sol" : "i-lua");
      b.setAttribute("aria-label", escuro ? "Usar tema claro" : "Usar tema escuro");
    });
  }
  document.querySelectorAll("button[data-tema]").forEach((b) => b.addEventListener("click", () => {
    const novo = temaAtual() === "escuro" ? "claro" : "escuro";
    gravarLocal(CHAVES.tema, novo);
    aplicarTema(novo);
  }));
  midiaEscura.addEventListener("change", () => aplicarTema(lerLocal(CHAVES.tema, "sistema")));
  aplicarTema(lerLocal(CHAVES.tema, "sistema"));

  /* =======================================================================
     4. COMUNICAÇÃO COM A API
     ======================================================================= */
  class ErroApi extends Error {
    constructor(mensagem, status, dados) { super(mensagem); this.status = status; this.dados = dados || {}; }
  }

  async function api(caminho, { metodo = "GET", corpo, tempoMax = 90000 } = {}) {
    const cabecalhos = { "Content-Type": "application/json" };
    if (estado.token) cabecalhos.Authorization = "Bearer " + estado.token;
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), tempoMax);
    let resp;
    try {
      resp = await fetch(API + caminho, { method: metodo, headers: cabecalhos, body: corpo ? JSON.stringify(corpo) : undefined, signal: controle.signal });
    } catch (e) {
      console.error("[BrigadIA] Falha de conexão com a API:", e);
      throw new ErroApi(e.name === "AbortError" ? "O servidor demorou demais para responder. Tente de novo." : "Não foi possível conectar ao servidor da BrigadIA. Verifique sua internet.", 0);
    } finally {
      clearTimeout(timer);
    }
    let dados = null;
    try { dados = await resp.json(); } catch { /* resposta sem JSON */ }
    if (resp.status === 401 && estado.token && !caminho.startsWith("/api/auth/login")) {
      encerrarSessao(dados?.error || "Sua sessão terminou. Entre novamente.");
    }
    if (!resp.ok) throw new ErroApi(dados?.error || `Erro ${resp.status} no servidor.`, resp.status, dados);
    return dados;
  }

  /* =======================================================================
     5. FORMATAÇÃO DAS RESPOSTAS (markdown-it, sem HTML bruto = sem XSS)
     ======================================================================= */
  const md = window.markdownit ? window.markdownit({ html: false, linkify: true, breaks: true }) : null;
  if (md) {
    const abrirLink = md.renderer.rules.link_open || ((tokens, i, opcoes, env, self) => self.renderToken(tokens, i, opcoes));
    md.renderer.rules.link_open = (tokens, i, opcoes, env, self) => {
      tokens[i].attrSet("target", "_blank");
      tokens[i].attrSet("rel", "noopener noreferrer");
      return abrirLink(tokens, i, opcoes, env, self);
    };
  } else {
    console.warn("[BrigadIA] markdown-it não carregou; as respostas aparecerão como texto simples.");
  }
  const formatar = (texto) => (md ? md.render(texto || "") : "<p>" + esc(texto).replace(/\n/g, "<br>") + "</p>");

  /* =======================================================================
     6. INICIALIZAÇÃO: acorda o servidor e restaura a sessão
     ======================================================================= */
  async function iniciar() {
    $("boot").hidden = false;
    $("boot-tentar").hidden = true;
    $("boot-dica").hidden = true;
    $("boot-texto").textContent = "Conectando à BrigadIA...";
    // No plano gratuito do Render o servidor "dorme": o primeiro acesso pode levar até 1 minuto
    const avisoLento = setTimeout(() => {
      $("boot-dica").hidden = false;
      $("boot-dica").textContent = "Acordando o servidor. No primeiro acesso do dia isso pode levar até 1 minuto.";
    }, 3500);
    try {
      await api("/api/health", { tempoMax: 75000 });
      const cfg = await api("/api/auth/config").catch(() => ({ allow_signup: true }));
      estado.allowSignup = cfg.allow_signup;
      $("aba-cadastrar").hidden = !estado.allowSignup;
      if (estado.token) {
        try {
          const { usuario } = await api("/api/auth/me");
          await abrirApp(usuario);
          return;
        } catch { /* token vencido: vai para o login */ }
      }
      mostrarLogin();
    } catch (e) {
      $("boot-texto").textContent = "Não foi possível conectar à BrigadIA";
      $("boot-dica").hidden = false;
      $("boot-dica").textContent = `Verifique sua internet. Se você é o desenvolvedor, confira se o backend está rodando em ${API}.`;
      $("boot-tentar").hidden = false;
      Som.tocar("erro");
    } finally {
      clearTimeout(avisoLento);
    }
  }
  $("boot-tentar").addEventListener("click", iniciar);

  /* =======================================================================
     7. LOGIN E CADASTRO
     ======================================================================= */
  const REGRAS_SENHA = [
    { texto: "Mínimo de 8 caracteres", teste: (s) => s.length >= 8 },
    { texto: "Uma letra maiúscula", teste: (s) => /\p{Lu}/u.test(s) },
    { texto: "Um número", teste: (s) => /\p{Nd}/u.test(s) },
    { texto: "Um caractere especial", teste: (s) => /[^\p{L}\p{N}\s]/u.test(s) },
  ];
  const senhaValida = (s) => REGRAS_SENHA.every((r) => r.teste(s));
  function desenharRegras(lista, senha) {
    lista.innerHTML = REGRAS_SENHA.map((r) => `<li class="${r.teste(senha) ? "ok" : ""}">${r.texto}</li>`).join("");
  }

  let modoAuth = "entrar";
  function trocarModoAuth(modo) {
    modoAuth = modo;
    const cadastro = modo === "cadastrar";
    $("aba-entrar").setAttribute("aria-selected", !cadastro);
    $("aba-cadastrar").setAttribute("aria-selected", cadastro);
    $("auth-titulo").textContent = cadastro ? "Criar conta" : "Entrar";
    $("auth-sub").textContent = cadastro ? "Só precisa de um login e uma senha segura." : "Use seu login para acessar seus chats.";
    $("auth-enviar").textContent = cadastro ? "Criar conta e entrar" : "Entrar";
    $("auth-senha").autocomplete = cadastro ? "new-password" : "current-password";
    $("auth-regras").hidden = !cadastro;
    desenharRegras($("auth-regras"), $("auth-senha").value);
    $("auth-erro").textContent = "";
  }
  $("aba-entrar").addEventListener("click", () => trocarModoAuth("entrar"));
  $("aba-cadastrar").addEventListener("click", () => trocarModoAuth("cadastrar"));
  $("auth-senha").addEventListener("input", () => desenharRegras($("auth-regras"), $("auth-senha").value));
  $("auth-login").addEventListener("input", (e) => { e.target.value = e.target.value.toLowerCase().replace(/\s/g, ""); });

  $("form-auth").addEventListener("submit", async (e) => {
    e.preventDefault();
    const login = $("auth-login").value.trim().toLowerCase();
    const senha = $("auth-senha").value;
    const falha = (msg, campo) => {
      $("auth-erro").textContent = msg;
      if (campo) { $(campo).setAttribute("aria-invalid", "true"); $(campo).focus(); }
      Som.tocar("erro");
    };
    $("auth-login").removeAttribute("aria-invalid");
    $("auth-senha").removeAttribute("aria-invalid");
    if (!login) return falha("Digite o seu login.", "auth-login");
    if (!senha) return falha("Digite a sua senha.", "auth-senha");
    if (modoAuth === "cadastrar") {
      if (!/^[a-z0-9._-]{3,32}$/.test(login)) return falha("O login deve ter de 3 a 32 caracteres: letras sem acento, números, ponto, hífen ou sublinhado.", "auth-login");
      if (!senhaValida(senha)) return falha("A senha ainda não cumpre todos os requisitos abaixo.", "auth-senha");
    }
    const botao = $("auth-enviar");
    botao.disabled = true;
    try {
      const dados = await api(modoAuth === "cadastrar" ? "/api/auth/register" : "/api/auth/login", { metodo: "POST", corpo: { login, senha } });
      estado.token = dados.token;
      gravarLocal(CHAVES.token, dados.token);
      $("form-auth").reset();
      await abrirApp(dados.usuario);
    } catch (erro) {
      falha(erro.message);
    } finally {
      botao.disabled = false;
    }
  });

  function mostrarLogin() {
    $("boot").hidden = true;
    $("app").hidden = true;
    $("auth").hidden = false;
    trocarModoAuth("entrar");
    criarBrasas();
    $("auth-login").focus();
  }

  // Brasas subindo na tela de login (efeito visual)
  function criarBrasas() {
    const area = $("brasas");
    if (area.childElementCount) return;
    for (let i = 0; i < 26; i++) {
      const b = document.createElement("span");
      b.className = "brasa";
      b.style.setProperty("--x", Math.random() * 100 + "%");
      b.style.setProperty("--t", 3 + Math.random() * 6 + "px");
      b.style.setProperty("--d", 5 + Math.random() * 6 + "s");
      b.style.setProperty("--atraso", -Math.random() * 10 + "s");
      b.style.setProperty("--deriva", (Math.random() * 80 - 40) + "px");
      area.appendChild(b);
    }
  }

  function encerrarSessao(mensagem) {
    estado.token = "";
    estado.usuario = null;
    estado.chats = [];
    estado.cache = {};
    estado.chatAtual = null;
    gravarLocal(CHAVES.token, null);
    document.querySelectorAll("dialog[open]").forEach((d) => d.close());
    mostrarLogin();
    if (mensagem) toast(mensagem, true);
  }
  $("btn-sair").addEventListener("click", () => { encerrarSessao(); toast("Você saiu da BrigadIA."); });

  /* =======================================================================
     8. APLICATIVO: abrir, lista de chats e navegação
     ======================================================================= */
  async function abrirApp(usuario) {
    estado.usuario = usuario;
    $("boot").hidden = true;
    $("auth").hidden = true;
    $("app").hidden = false;
    $("usuario-nome").textContent = usuario.login;
    $("usuario-letra").textContent = usuario.login.charAt(0).toUpperCase();
    $("usuario-selo").hidden = !usuario.is_admin;
    $("btn-admin").hidden = !usuario.is_admin;
    atualizarBotaoSom();
    novoChat();
    await carregarChats();
    Som.tocar("abrir");
    // Na primeira vez de cada usuário, mostra as instruções de uso
    if (lerLocal(CHAVES.ajudaVista + usuario.login, "0") !== "1") {
      gravarLocal(CHAVES.ajudaVista + usuario.login, "1");
      abrirAjuda();
    }
  }

  async function carregarChats() {
    $("lista-chats").innerHTML = '<p class="lista-vazia">Carregando chats...</p>';
    try {
      estado.chats = (await api("/api/chats")).chats;
      desenharLista();
    } catch (e) {
      $("lista-chats").innerHTML = `<p class="lista-vazia">Não foi possível carregar os chats. <button class="btn btn-sm" type="button" id="recarregar-chats">Tentar de novo</button></p>`;
      $("recarregar-chats").addEventListener("click", carregarChats);
    }
  }

  function grupoDaData(iso) {
    const data = new Date(iso), hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const dia = 86400000;
    if (data >= hoje) return "Hoje";
    if (data >= hoje - dia) return "Ontem";
    if (data >= hoje - 7 * dia) return "Últimos 7 dias";
    if (data >= hoje - 30 * dia) return "Últimos 30 dias";
    return "Mais antigos";
  }

  function desenharLista() {
    const nav = $("lista-chats");
    const termo = $("busca").value.trim().toLowerCase();
    const lista = estado.chats.filter((c) => !termo || c.titulo.toLowerCase().includes(termo));
    if (!estado.chats.length) { nav.innerHTML = '<p class="lista-vazia">Nenhum chat ainda. Faça sua primeira pergunta!</p>'; return; }
    if (!lista.length) { nav.innerHTML = `<p class="lista-vazia">Nenhum chat com "${esc(termo)}".</p>`; return; }
    let grupo = "", html = "";
    lista.forEach((c, i) => {
      const g = grupoDaData(c.atualizado_em);
      if (g !== grupo) { grupo = g; html += `<p class="grupo">${g}</p>`; }
      html += `<button class="item-chat" type="button" data-id="${c.id}" style="--i:${Math.min(i, 12)}" aria-current="${c.id === estado.chatAtual}"><span>${esc(c.titulo)}</span></button>`;
    });
    nav.innerHTML = html;
  }
  $("busca").addEventListener("input", desenharLista);
  $("lista-chats").addEventListener("click", (e) => {
    const item = e.target.closest(".item-chat");
    if (item) abrirChat(Number(item.dataset.id));
  });

  function atualizarTopo() {
    const chat = estado.chats.find((c) => c.id === estado.chatAtual);
    $("titulo-chat").textContent = chat ? chat.titulo : "Novo chat";
    $("btn-renomear").hidden = !chat;
    $("btn-excluir").hidden = !chat;
  }

  function novoChat() {
    estado.visao++;
    estado.chatAtual = null;
    atualizarTopo();
    desenharBoasVindas();
    desenharLista();
    fecharMenu();
    $("pergunta").focus({ preventScroll: true });
  }
  $("btn-novo").addEventListener("click", novoChat);

  async function abrirChat(id) {
    const visao = ++estado.visao;
    estado.chatAtual = id;
    atualizarTopo();
    desenharLista();
    fecharMenu();
    const area = $("mensagens");
    if (!estado.cache[id]) {
      area.innerHTML = '<div class="trilha"><p class="sub">Carregando conversa...</p></div>';
      try {
        estado.cache[id] = (await api(`/api/chats/${id}/mensagens`)).mensagens;
      } catch (e) {
        if (visao !== estado.visao) return;
        area.innerHTML = `<div class="trilha"><div class="erro-msg"><strong>Não foi possível abrir este chat.</strong><span>${esc(e.message)}</span><button class="btn btn-sm" type="button" id="reabrir">Tentar de novo</button></div></div>`;
        $("reabrir").addEventListener("click", () => abrirChat(id));
        return;
      }
    }
    if (visao !== estado.visao) return;   // o usuário já trocou de chat
    desenharConversa(estado.cache[id]);
  }

  // Renomear e excluir o chat aberto
  $("btn-renomear").addEventListener("click", async () => {
    const chat = estado.chats.find((c) => c.id === estado.chatAtual);
    if (!chat) return;
    const titulo = await pedirTexto("Renomear chat", "Nome do chat", chat.titulo);
    if (!titulo || titulo === chat.titulo) return;
    try {
      const { chat: atualizado } = await api(`/api/chats/${chat.id}`, { metodo: "PATCH", corpo: { titulo } });
      Object.assign(chat, atualizado);
      atualizarTopo();
      desenharLista();
      toast("Chat renomeado.");
    } catch (e) { toast(e.message, true); }
  });
  $("btn-excluir").addEventListener("click", async () => {
    const chat = estado.chats.find((c) => c.id === estado.chatAtual);
    if (!chat) return;
    if (!(await confirmar("Excluir chat?", `"${chat.titulo}" e todas as mensagens dele serão apagados. Não dá para desfazer.`, "Excluir"))) return;
    try {
      await api(`/api/chats/${chat.id}`, { metodo: "DELETE" });
      estado.chats = estado.chats.filter((c) => c.id !== chat.id);
      delete estado.cache[chat.id];
      novoChat();
      toast("Chat excluído.");
    } catch (e) { toast(e.message, true); }
  });

  /* =======================================================================
     9. CONVERSA: desenhar mensagens, enviar e receber
     ======================================================================= */
  function desenharBoasVindas() {
    const nome = estado.usuario ? estado.usuario.login : "";
    $("mensagens").innerHTML = `
      <div class="boas-vindas"><div class="boas-vindas-caixa">
        <svg class="logo-grande" aria-hidden="true"><use href="#logo"/></svg>
        <h2>Olá${nome ? ", " + esc(nome) : ""}! Como posso ajudar a brigada hoje?</h2>
        <p>Pergunte sobre prevenção e combate a incêndio, extintores, rotas de fuga, abandono de área ou primeiros socorros.</p>
        <div class="sugestoes">${SUGESTOES.map(([t, p], i) => `<button class="sugestao" type="button" style="--i:${i}" data-pergunta="${esc(p)}"><b>${esc(t)}</b>${esc(p)}</button>`).join("")}</div>
      </div></div>`;
  }
  $("mensagens").addEventListener("click", (e) => {
    const s = e.target.closest(".sugestao");
    if (s) enviar(s.dataset.pergunta);
  });

  function trilha() {
    let t = $("mensagens").querySelector(".trilha");
    if (!t) { $("mensagens").innerHTML = '<div class="trilha"></div>'; t = $("mensagens").querySelector(".trilha"); }
    return t;
  }
  const rolarParaFim = () => { const a = $("mensagens"); a.scrollTop = a.scrollHeight; };

  function elementoMensagem(m) {
    const el = document.createElement("article");
    if (m.papel === "user") {
      el.className = "msg msg-usuario";
      el.innerHTML = '<div class="bolha"></div>';
      el.querySelector(".bolha").textContent = m.conteudo;
      return el;
    }
    el.className = "msg msg-ia";
    el.innerHTML = `<span class="avatar-ia" aria-hidden="true"><svg><use href="#logo"/></svg></span>
      <div class="corpo-ia"><span class="nome-ia">BrigadIA</span><div class="md">${formatar(m.conteudo)}</div>
      <div class="acoes-msg"><button class="btn" type="button" data-copiar>${icone("i-copiar")}Copiar</button></div></div>`;
    el.querySelector("[data-copiar]").addEventListener("click", async (e) => {
      const b = e.currentTarget;
      try { await navigator.clipboard.writeText(m.conteudo); b.innerHTML = icone("i-check") + "Copiado"; }
      catch { b.textContent = "Não foi possível copiar"; }
      setTimeout(() => { b.innerHTML = icone("i-copiar") + "Copiar"; }, 1600);
    });
    return el;
  }

  function desenharConversa(mensagens) {
    if (!mensagens.length) { desenharBoasVindas(); return; }
    $("mensagens").innerHTML = '<div class="trilha"></div>';
    const t = trilha();
    mensagens.forEach((m) => t.appendChild(elementoMensagem(m)));
    rolarParaFim();
  }

  function indicadorDigitando() {
    const el = document.createElement("article");
    el.className = "msg msg-ia";
    el.innerHTML = `<span class="avatar-ia" aria-hidden="true"><svg><use href="#logo"/></svg></span>
      <div class="corpo-ia"><span class="nome-ia">BrigadIA está escrevendo</span><span class="digitando" aria-label="Gerando resposta"><i></i><i></i><i></i></span></div>`;
    const timer = setTimeout(() => {
      el.querySelector(".corpo-ia").insertAdjacentHTML("beforeend", '<p class="aviso-lento">Ainda trabalhando... se o servidor estava em repouso, a primeira resposta pode levar até 1 minuto.</p>');
      rolarParaFim();
    }, 8000);
    el.remover = () => { clearTimeout(timer); el.remove(); };
    return el;
  }

  function modoEnviando(sim) {
    estado.enviando = sim;
    const b = $("btn-enviar");
    b.disabled = sim;
    b.classList.toggle("ocupado", sim);
    b.innerHTML = icone(sim ? "i-recarregar" : "i-enviar");
  }

  async function enviar(textoBruto) {
    const texto = (textoBruto ?? $("pergunta").value).trim();
    if (!texto || estado.enviando) return;
    if (texto.length > MAX_CARACTERES) { toast(`A pergunta pode ter no máximo ${MAX_CARACTERES} caracteres.`, true); return; }
    const visao = estado.visao, chatId = estado.chatAtual;
    if (textoBruto === undefined) { $("pergunta").value = ""; ajustarAltura(); }
    modoEnviando(true);
    Som.tocar("enviar");

    const t = trilha();
    const pendente = elementoMensagem({ papel: "user", conteudo: texto });
    pendente.classList.add("pendente");
    t.appendChild(pendente);
    const digitando = indicadorDigitando();
    t.appendChild(digitando);
    rolarParaFim();

    try {
      const dados = await api("/api/mensagens", { metodo: "POST", corpo: { chat_id: chatId, conteudo: texto } });
      // Atualiza a lista de chats (chat novo entra no topo)
      const existente = estado.chats.find((c) => c.id === dados.chat.id);
      if (existente) Object.assign(existente, dados.chat);
      else estado.chats.unshift(dados.chat);
      estado.chats.sort((a, b) => b.atualizado_em.localeCompare(a.atualizado_em));
      estado.cache[dados.chat.id] = (estado.cache[dados.chat.id] || []).concat(dados.mensagens);
      if (visao === estado.visao) {          // ainda estamos no mesmo chat: desenha a resposta
        estado.chatAtual = dados.chat.id;
        digitando.remover();
        pendente.classList.remove("pendente");
        t.appendChild(elementoMensagem(dados.mensagens[1]));
        rolarParaFim();
        atualizarTopo();
      }
      desenharLista();
      Som.tocar("resposta");
    } catch (erro) {
      digitando.remover();
      if (visao !== estado.visao) { toast("Sua última pergunta não foi respondida: " + erro.message, true); return; }
      const caixa = document.createElement("div");
      caixa.className = "erro-msg";
      caixa.setAttribute("role", "alert");
      caixa.innerHTML = `<strong>Não foi possível responder.</strong><span>${esc(erro.message)}</span><button class="btn btn-sm" type="button">${icone("i-recarregar")}Tentar de novo</button>`;
      caixa.querySelector("button").addEventListener("click", () => { caixa.remove(); pendente.remove(); enviar(texto); });
      t.appendChild(caixa);
      rolarParaFim();
      Som.tocar("erro");
    } finally {
      modoEnviando(false);
      if (visao === estado.visao) $("pergunta").focus({ preventScroll: true });
    }
  }

  $("compositor").addEventListener("submit", (e) => { e.preventDefault(); enviar(); });
  $("pergunta").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); enviar(); }
  });
  function ajustarAltura() {
    const t = $("pergunta");
    t.style.height = "auto";
    t.style.height = Math.min(t.scrollHeight, 200) + "px";
    const n = t.value.length, c = $("contador");
    c.textContent = `${n}/${MAX_CARACTERES}`;
    c.classList.toggle("alerta", n > MAX_CARACTERES * 0.9);
  }
  $("pergunta").addEventListener("input", ajustarAltura);

  /* =======================================================================
     10. JANELAS: instruções, confirmação, texto e senha
     ======================================================================= */
  document.querySelectorAll("dialog").forEach((d) => {
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });          // clique fora fecha
    d.querySelectorAll("[data-fechar]").forEach((b) => b.addEventListener("click", () => d.close()));
  });

  function abrirAjuda() { $("dlg-ajuda").showModal(); Som.tocar("abrir"); }
  $("btn-ajuda").addEventListener("click", abrirAjuda);
  $("btn-ajuda-topo").addEventListener("click", abrirAjuda);

  function confirmar(titulo, texto, rotulo = "Confirmar") {
    return new Promise((resolver) => {
      const d = $("dlg-confirmar");
      $("confirmar-titulo").textContent = titulo;
      $("confirmar-texto").textContent = texto;
      $("confirmar-sim").textContent = rotulo;
      d.returnValue = "";
      d.addEventListener("close", () => resolver(d.returnValue === "sim"), { once: true });
      d.showModal();
    });
  }

  function pedirTexto(titulo, rotulo, valor) {
    return new Promise((resolver) => {
      const d = $("dlg-texto"), campo = $("texto-valor");
      $("texto-titulo").textContent = titulo;
      $("texto-rotulo").textContent = rotulo;
      $("texto-erro").textContent = "";
      campo.value = valor || "";
      let resultado = null;
      const enviarForm = (e) => {
        e.preventDefault();
        const v = campo.value.trim();
        if (!v) { $("texto-erro").textContent = "Digite um nome."; return; }
        resultado = v;
        d.close();
      };
      $("form-texto").addEventListener("submit", enviarForm);
      d.addEventListener("close", () => { $("form-texto").removeEventListener("submit", enviarForm); resolver(resultado); }, { once: true });
      d.showModal();
      campo.select();
    });
  }

  // Janela de senha: troca da própria senha ou redefinição feita pelo admin
  let acaoSenha = null;
  function abrirSenha({ titulo, sub, pedirAtual, aoSalvar }) {
    $("senha-titulo").textContent = titulo;
    $("senha-sub").textContent = sub || "";
    $("senha-sub").hidden = !sub;
    $("senha-atual-campo").hidden = !pedirAtual;
    $("form-senha").reset();
    $("senha-erro").textContent = "";
    desenharRegras($("senha-regras"), "");
    acaoSenha = { pedirAtual, aoSalvar };
    $("dlg-senha").showModal();
    (pedirAtual ? $("senha-atual") : $("senha-nova")).focus();
  }
  $("senha-nova").addEventListener("input", () => desenharRegras($("senha-regras"), $("senha-nova").value));
  $("form-senha").addEventListener("submit", async (e) => {
    e.preventDefault();
    const atual = $("senha-atual").value, nova = $("senha-nova").value;
    if (acaoSenha.pedirAtual && !atual) { $("senha-erro").textContent = "Digite a senha atual."; return; }
    if (!senhaValida(nova)) { $("senha-erro").textContent = "A nova senha ainda não cumpre todos os requisitos."; Som.tocar("erro"); return; }
    try {
      await acaoSenha.aoSalvar(atual, nova);
      $("dlg-senha").close();
    } catch (erro) { $("senha-erro").textContent = erro.message; Som.tocar("erro"); }
  });
  $("btn-minha-senha").addEventListener("click", () => abrirSenha({
    titulo: "Alterar minha senha",
    sub: "Os outros aparelhos conectados à sua conta serão desconectados.",
    pedirAtual: true,
    aoSalvar: async (atual, nova) => {
      const dados = await api("/api/auth/senha", { metodo: "POST", corpo: { atual, nova } });
      estado.token = dados.token;
      gravarLocal(CHAVES.token, dados.token);
      toast("Senha alterada com sucesso.");
    },
  }));

  // Botões de mostrar/ocultar senha
  document.querySelectorAll("[data-ver-senha]").forEach((b) => b.addEventListener("click", () => {
    const campo = $(b.dataset.verSenha), mostrar = campo.type === "password";
    campo.type = mostrar ? "text" : "password";
    b.innerHTML = icone(mostrar ? "i-olho-off" : "i-olho");
    b.setAttribute("aria-label", mostrar ? "Ocultar senha" : "Mostrar senha");
  }));

  /* =======================================================================
     11. PAINEL DO ADMINISTRADOR
     ======================================================================= */
  const fmtData = (iso) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "nunca");

  function abrirAdmin() {
    trocarAbaAdmin("usuarios");
    $("dlg-admin").showModal();
    Som.tocar("abrir");
  }
  $("btn-admin").addEventListener("click", abrirAdmin);

  function trocarAbaAdmin(aba) {
    document.querySelectorAll("[data-aba]").forEach((b) => b.setAttribute("aria-selected", b.dataset.aba === aba));
    document.querySelectorAll("[data-painel]").forEach((p) => { p.hidden = p.dataset.painel !== aba; });
    ({ usuarios: carregarUsuarios, config: carregarConfig, status: carregarStatus })[aba]();
  }
  document.querySelectorAll("[data-aba]").forEach((b) => b.addEventListener("click", () => trocarAbaAdmin(b.dataset.aba)));

  // ----- Usuários -----
  async function carregarUsuarios() {
    const area = $("admin-usuarios");
    area.innerHTML = '<p class="estado-carregando">Carregando usuários...</p>';
    try {
      const { usuarios } = await api("/api/admin/usuarios");
      area.innerHTML = `<table class="tabela-usuarios"><thead><tr><th>Login</th><th>Perfil</th><th>Situação</th><th>Chats</th><th>Último acesso</th><th></th></tr></thead><tbody>
        ${usuarios.map((u, i) => `<tr style="animation-delay:${Math.min(i, 10) * 30}ms">
          <td><b>${esc(u.login)}</b>${u.voce ? ' <span class="pilula">você</span>' : ""}</td>
          <td>${u.is_admin ? '<span class="pilula admin">Admin</span>' : '<span class="pilula">Usuário</span>'}</td>
          <td>${u.ativo ? '<span class="pilula ok">Ativo</span>' : '<span class="pilula ruim">Bloqueado</span>'}</td>
          <td>${u.chats}</td>
          <td>${fmtData(u.ultimo_acesso)}</td>
          <td>${u.voce ? "" : `<div class="acoes-usuario">
            <button class="btn btn-sm btn-contorno" type="button" data-acao="ativo" data-id="${u.id}" data-valor="${!u.ativo}">${u.ativo ? "Bloquear" : "Desbloquear"}</button>
            <button class="btn btn-sm btn-contorno" type="button" data-acao="senha" data-id="${u.id}" data-login="${esc(u.login)}">Senha</button>
            <button class="btn btn-sm btn-contorno" type="button" data-acao="admin" data-id="${u.id}" data-valor="${!u.is_admin}">${u.is_admin ? "Tirar admin" : "Tornar admin"}</button>
            <button class="btn btn-sm btn-perigo" type="button" data-acao="excluir" data-id="${u.id}" data-login="${esc(u.login)}">Excluir</button></div>`}</td>
        </tr>`).join("")}</tbody></table>`;
    } catch (e) {
      area.innerHTML = `<p class="erro-texto">${esc(e.message)}</p>`;
    }
  }
  $("admin-usuarios").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-acao]");
    if (!b) return;
    const id = b.dataset.id, valor = b.dataset.valor === "true";
    try {
      if (b.dataset.acao === "ativo") {
        await api(`/api/admin/usuarios/${id}`, { metodo: "PATCH", corpo: { ativo: valor } });
        toast(valor ? "Usuário desbloqueado." : "Usuário bloqueado.");
      } else if (b.dataset.acao === "admin") {
        await api(`/api/admin/usuarios/${id}`, { metodo: "PATCH", corpo: { is_admin: valor } });
        toast(valor ? "Agora é administrador." : "Permissão de administrador removida.");
      } else if (b.dataset.acao === "senha") {
        abrirSenha({
          titulo: "Redefinir senha", sub: `Nova senha para "${b.dataset.login}".`, pedirAtual: false,
          aoSalvar: async (_atual, nova) => { await api(`/api/admin/usuarios/${id}/senha`, { metodo: "POST", corpo: { senha: nova } }); toast("Senha redefinida."); },
        });
        return;
      } else if (b.dataset.acao === "excluir") {
        $("dlg-admin").close();
        const ok = await confirmar("Excluir usuário?", `A conta "${b.dataset.login}" e todos os chats dela serão apagados.`, "Excluir");
        $("dlg-admin").showModal();
        if (!ok) return;
        await api(`/api/admin/usuarios/${id}`, { metodo: "DELETE" });
        toast("Usuário excluído.");
      }
      carregarUsuarios();
    } catch (erro) { toast(erro.message, true); }
  });

  // ----- Configurações -----
  async function carregarConfig() {
    try {
      const { valores, padroes, chaves } = await api("/api/admin/config");
      const nomes = { groq: "Groq", gemini: "Gemini" };
      $("cfg-provider").innerHTML = `
        <option value="env">Definido pelo servidor (.env: ${nomes[padroes.provider]})</option>
        <option value="groq">Groq${chaves.groq ? "" : " (sem chave configurada)"}</option>
        <option value="gemini">Gemini${chaves.gemini ? "" : " (sem chave configurada)"}</option>`;
      $("cfg-provider").value = valores.provider || "env";
      $("cfg-groq").value = valores.groq_model;
      $("cfg-groq").placeholder = padroes.groq_model;
      $("cfg-gemini").value = valores.gemini_model;
      $("cfg-gemini").placeholder = padroes.gemini_model;
      $("cfg-temp").value = valores.temperature;
      $("cfg-temp-valor").textContent = valores.temperature;
      $("cfg-cadastro").checked = valores.allow_signup === "1";
      $("cfg-unidade").value = valores.unidade_info;
    } catch (e) { toast(e.message, true); }
  }
  $("cfg-temp").addEventListener("input", () => { $("cfg-temp-valor").textContent = $("cfg-temp").value; });
  $("form-config").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/api/admin/config", { metodo: "PUT", corpo: {
        provider: $("cfg-provider").value,
        groq_model: $("cfg-groq").value,
        gemini_model: $("cfg-gemini").value,
        temperature: Number($("cfg-temp").value),
        allow_signup: $("cfg-cadastro").checked,
        unidade_info: $("cfg-unidade").value,
      } });
      toast("Configurações salvas.");
    } catch (erro) { toast(erro.message, true); }
  });

  // ----- Status da IA -----
  async function carregarStatus() {
    const area = $("admin-status");
    area.innerHTML = '<p class="estado-carregando">Carregando situação da IA...</p>';
    try {
      const s = await api("/api/admin/status");
      desenharStatus(s);
    } catch (e) { area.innerHTML = `<p class="erro-texto">${esc(e.message)}</p>`; }
  }
  function desenharStatus(s, teste) {
    const nomes = { groq: "Groq", gemini: "Gemini" };
    $("admin-status").innerHTML = `
      <div class="cartoes">
        <div class="cartao"><b>${s.totais.usuarios}</b><span>usuários</span></div>
        <div class="cartao"><b>${s.totais.chats}</b><span>chats</span></div>
        <div class="cartao"><b>${s.totais.mensagens}</b><span>perguntas</span></div>
        <div class="cartao"><b>${s.totais.bloqueadas}</b><span>tentativas de burlar</span></div>
      </div>
      <p><b>Provedor principal:</b> ${nomes[s.provedor_principal]} · Groq: <span class="mono">${esc(s.modelos.groq)}</span> · Gemini: <span class="mono">${esc(s.modelos.gemini)}</span></p>
      <div class="slots">${s.slots.length ? s.slots.map((k) => `
        <div class="slot"><div><b>${nomes[k.provedor]}</b> <span class="mono">${esc(k.chave)}</span>
          <small>${k.respostas} respostas${k.ultimo_erro ? " · último aviso: " + esc(k.ultimo_erro) : ""}</small></div>
          ${k.status === "ativa" ? '<span class="pilula ok">Ativa</span>' : `<span class="pilula ruim">Em pausa (${k.pausa_segundos}s)</span>`}</div>`).join("")
        : '<p class="erro-texto">Nenhuma chave configurada. Preencha GROQ_API_KEY e/ou GEMINI_API_KEY no .env do backend.</p>'}</div>
      ${teste ? `<p class="${teste.ok ? "" : "erro-texto"}">${teste.ok ? `Teste concluído: respondeu via ${nomes[teste.provedor]} (${esc(teste.modelo)}) em ${(teste.ms / 1000).toFixed(1)} s.` : esc(teste.erro)}</p>` : ""}
      <p class="dica">A situação das chaves é contada em cada processo do servidor e volta a zero quando ele reinicia.</p>
      <div class="dlg-acoes"><button class="btn btn-contorno" type="button" id="status-atualizar">${icone("i-recarregar")}Atualizar</button><button class="btn btn-primario" type="button" id="status-testar">Testar conexão com a IA</button></div>`;
    $("status-atualizar").addEventListener("click", carregarStatus);
    $("status-testar").addEventListener("click", async (e) => {
      e.currentTarget.disabled = true;
      e.currentTarget.textContent = "Testando...";
      try {
        const resultado = await api("/api/admin/testar", { metodo: "POST" });
        desenharStatus({ ...(await api("/api/admin/status")) }, resultado);
        Som.tocar(resultado.ok ? "resposta" : "erro");
      } catch (erro) { toast(erro.message, true); carregarStatus(); }
    });
  }

  /* =======================================================================
     12. MENU LATERAL NO CELULAR
     ======================================================================= */
  function abrirMenu() { $("app").classList.add("menu-aberto"); $("btn-abrir-menu").setAttribute("aria-expanded", "true"); }
  function fecharMenu() { $("app").classList.remove("menu-aberto"); $("btn-abrir-menu").setAttribute("aria-expanded", "false"); }
  $("btn-abrir-menu").addEventListener("click", abrirMenu);
  $("btn-fechar-menu").addEventListener("click", fecharMenu);
  $("veu").addEventListener("click", fecharMenu);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("app").classList.contains("menu-aberto")) fecharMenu(); });

  /* =======================================================================
     13. INÍCIO
     ======================================================================= */
  $("btn-som").addEventListener("click", () => Som.alternar());
  atualizarBotaoSom();
  iniciar();
})();

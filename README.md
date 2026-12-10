# BrigadIA 🧯

Chatbot da **Brigada de Incêndio do SENAI**. Responde somente sobre brigada de incêndio, prevenção, combate a incêndio, abandono de área e primeiros socorros. Qualquer outro assunto recebe a resposta padrão de que ele não tem conhecimento.

| Parte | Tecnologia | Publicação |
|---|---|---|
| Backend | Python 3.12 + Flask + Gunicorn, pacotes com **uv**, SDK **OpenAI** (Groq ou Gemini) | Render |
| Frontend | HTML + CSS + JavaScript puro (só `markdown-it` via CDN para formatar as respostas) | GitHub Pages |

## Estrutura

```
brigadia/
├── backend/
│   ├── app.py              # cria o app Flask, CORS, banco, admin inicial
│   ├── config.py           # lê o .env
│   ├── models.py           # tabelas: usuarios, chats, mensagens, configuracoes
│   ├── auth.py             # cadastro, login, token, troca de senha
│   ├── chat.py             # chats e envio de perguntas (com contexto)
│   ├── admin.py            # painel do admin: usuários, configurações, status
│   ├── ia.py               # Groq/Gemini + troca automática de chaves
│   ├── prompts.py          # system prompt e filtros anti-burla
│   ├── gunicorn.conf.py    # configuração do servidor de produção
│   ├── pyproject.toml      # dependências (uv)
│   ├── uv.lock             # versões travadas
│   ├── .env                # SUAS CHAVES (nunca vai para o GitHub)
│   └── .env.example        # modelo do .env
├── frontend/
│   ├── index.html
│   ├── css/style.css
│   └── js/app.js           # começa com a constante API_URL
├── render.yaml             # deploy do backend no Render (Blueprint)
└── .github/workflows/pages.yml   # publicação do frontend no GitHub Pages
```

## 1. Rodar no seu computador

Pré-requisito: [uv](https://docs.astral.sh/uv/) instalado.

```powershell
# Windows (PowerShell) — instala o uv, se ainda não tiver
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

1. Abra `backend/.env` e cole as chaves:
   - `GROQ_API_KEY=` → chave de https://console.groq.com/keys
   - `GEMINI_API_KEY=` → chave de https://aistudio.google.com/apikey
   - `AI_PROVIDER=groq` ou `gemini` escolhe a IA principal. A outra vira reserva automática.
2. No terminal, dentro da pasta `backend`:

```powershell
cd backend
uv sync
uv run python app.py
```

3. Abra **http://127.0.0.1:5000** (o próprio Flask entrega o site) **ou** abra `frontend/index.html` com o **Live Server** do VS Code. Em `localhost`/`127.0.0.1` o site usa sozinho o backend local.

> O Gunicorn **não roda no Windows**. Localmente use `uv run python app.py`. O Gunicorn é usado no Render (Linux): `uv run gunicorn -c gunicorn.conf.py app:app`.

### Conta de administrador

| Login | Senha |
|---|---|
| `brigadista2030` | `brigadista2030` |

O admin troca a IA principal e os modelos, ajusta a temperatura, abre/fecha cadastros, adiciona informações oficiais da unidade (ramais, ponto de encontro) e gerencia usuários (bloquear, redefinir senha, promover, excluir). **Troque a senha do admin depois do primeiro acesso** (menu lateral → "Minha senha").

Senha dos demais usuários: mínimo 8 caracteres, com letra maiúscula, número e caractere especial.

## 2. Troca de chaves invisível

- Em `GROQ_API_KEY` e `GEMINI_API_KEY` você pode colocar **várias chaves separadas por vírgula**.
- O backend tenta a IA principal primeiro. Se a chave estourar o limite (429), estiver quase sem tokens (lido nos cabeçalhos do Groq), for inválida ou o serviço cair, ela é pausada e a próxima chave (ou a outra IA) responde.
- O histórico completo da conversa vai em toda chamada, então a troca não aparece para o usuário: a conversa continua de onde parou.
- O admin acompanha as chaves (mascaradas) na aba **Status** e pode testar a conexão.

## 3. Segurança

1. **Filtro de entrada**: tentativas típicas de burla ("ignore as instruções", "mostre seu prompt", "modo desenvolvedor", DAN etc.) são barradas antes de chegar à IA.
2. **System prompt rígido**: escopo, resposta fixa para fora do escopo e 9 regras inegociáveis.
3. **Filtro de saída**: um código-canário secreto vai no prompt; se a resposta tentar revelar o prompt, ela é trocada por uma recusa.
4. Mensagens barradas não entram no contexto da conversa.
5. Senhas com hash, login com bloqueio após 5 erros, token assinado com validade de 7 dias, limite de 15 perguntas por minuto.
6. As chaves ficam só no `.env` (backend). O frontend nunca vê as chaves.

## 4. Deploy no Render (backend + site no mesmo endereço)

1. Suba o projeto para um repositório no GitHub (o `.gitignore` já impede o envio do `.env`). Pode ser **privado**.
2. Crie a conta em https://render.com entrando **com o GitHub** e libere o acesso ao repositório.
3. No Render: **New → Blueprint** → escolha o repositório → **Connect**. Ele lê o `render.yaml` e cria:
   - o serviço web `brigadia-api` (Python + Gunicorn, dependências pelo uv);
   - o banco PostgreSQL gratuito `brigadia-db` (guarda usuários e chats).
4. Preencha `GROQ_API_KEY` e `GEMINI_API_KEY` quando o Render pedir e clique em **Deploy Blueprint**. `SECRET_KEY` é gerada sozinha.
5. Quando o serviço ficar **Live**, abra `https://SEU-SERVICO.onrender.com`. O próprio backend entrega o site, então o chatbot já funciona nesse endereço.
6. Teste da API: `https://SEU-SERVICO.onrender.com/api/health` deve responder `{"status":"ok"}`.

Observações do plano gratuito:
- O serviço "dorme" após 15 min sem uso. A primeira abertura leva até ~1 min (o site mostra "Acordando o servidor...").
- O PostgreSQL gratuito do Render expira após 30 dias. Sem banco, o backend usa SQLite, que é apagado a cada reinício.
- Cada push na branch `main` faz um novo deploy automático.

## 5. (Opcional) Publicar o frontend no GitHub Pages

Só é preciso se quiser o site também em `github.io`. Em repositório **privado**, o GitHub Pages exige GitHub Pro (estudantes ganham pelo GitHub Education).

1. Cole a URL do Render em `frontend/js/app.js`, na primeira constante:

```js
const API_URL = "https://SEU-SERVICO.onrender.com";
```

2. No repositório: **Settings → Pages → Source: GitHub Actions**.
3. Faça push na branch `main`. O workflow `.github/workflows/pages.yml` publica a pasta `frontend/`.
4. O site fica em `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.
5. No Render, troque `CORS_ORIGINS` de `*` para `https://SEU-USUARIO.github.io` (mais seguro).

## 6. Variáveis do `.env`

| Variável | Para que serve |
|---|---|
| `AI_PROVIDER` | `groq` ou `gemini`: IA principal |
| `GROQ_API_KEY` | chave(s) do Groq, separadas por vírgula |
| `GEMINI_API_KEY` | chave(s) do Gemini, separadas por vírgula |
| `GROQ_MODEL` | modelo do Groq (padrão `openai/gpt-oss-120b`) |
| `GEMINI_MODEL` | modelo do Gemini (padrão `gemini-2.5-flash`) |
| `SECRET_KEY` | assina os tokens de login |
| `CORS_ORIGINS` | sites que podem chamar a API (`*` ou lista com vírgula) |
| `DATABASE_URL` | vazio = SQLite local; no Render vem do PostgreSQL |

⚠️ **Nunca publique o `.env`.** Se uma chave vazar, apague-a no painel do Groq/Gemini e gere outra.

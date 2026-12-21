# Local PDF Chatbot

A simple chatbot that runs on your own computer. Chat with a local AI model, upload a small PDF and ask questions about it, or let the bot search the web for fresh information.

<!-- After you run the app, take a screenshot, save it as docs/screenshot.png and remove this line's comment marks:
![Screenshot](docs/screenshot.png)
-->

## Features

- Streaming answers, like ChatGPT, with a **Stop** button
- New chat and old chat resume, with the chat list in a left sidebar
- Chats are saved in a SQLite database
- Upload a PDF (up to 5 pages) and ask questions about it (basic RAG)
- Web search with Tavily for news, weather and other fresh information
- The AI model runs on your computer with Ollama. No login

## How it works

1. The web page (HTML, CSS, JavaScript) talks to a **FastAPI** server.
2. The server runs a **LangGraph** chatbot that uses a local model through **Ollama**.
3. Every chat is saved in SQLite (`chatbot.db`), so you can open it again later.
4. A PDF is split into small parts and stored in **FAISS**. When you ask about it, the bot finds the best matching parts and answers from them.
5. For fresh information, the bot calls the **Tavily** search tool.

## Requirements

- Python 3.11 or newer
- [Ollama](https://ollama.com/download), installed and running
- A free [Tavily](https://tavily.com) API key for web search
- About 8 GB RAM

## Setup

```bash
# 1. Download the two models (one time)
ollama pull qwen3.5:4b
ollama pull qwen3-embedding:0.6b

# 2. Create a virtual environment and install packages
python -m venv venv
venv\Scripts\activate          # Windows
# source venv/bin/activate     # macOS / Linux
pip install -r requirements.txt

# 3. Add your Tavily key: copy .env.example to .env, then put your key inside
#    TAVILY_API_KEY=your_key_here

# 4. Start the app
uvicorn main:app
```

Open **http://127.0.0.1:8000** in your browser. The API documentation is at `/docs`.

## How to use

1. Type a question and press **Send**. Press **Stop** to cancel an answer.
2. Click the paperclip to add a PDF, then ask about it.
3. Click **+ New chat** to start again. Click a title in the sidebar to resume an old chat.

The PDF is kept in memory only. After you restart the server, upload it again. Chat messages stay in the database.

## Project structure

```
├── chatbot.py         LangGraph chatbot, tools and PDF search
├── main.py            FastAPI server and API endpoints
├── static/
│   ├── index.html     Page
│   ├── style.css      Design
│   └── script.js      Chat, sidebar and upload logic
├── requirements.txt
└── .env.example
```

To use another Ollama model, change the `model=` names at the top of `chatbot.py`.

## Show it online (demo)

Your computer runs the model, so use a temporary tunnel to share it:

```bash
cloudflared tunnel --url http://localhost:8000
```

Open the `trycloudflare.com` link it prints. The link stops working when you close the command. Anyone with the link can use your app and see its saved chats, so share it only with people you trust. For a clean demo, stop the server and delete `chatbot.db` first. It is created again on the next start.

## Limits

- One PDF per chat, up to 5 pages and 5 MB
- Scanned PDFs without text are not supported
- Small local models can make mistakes, so check important answers
- There is no login. This is a learning project, not a production app

## Troubleshooting

- **The app does not start and shows a Tavily error:** create the `.env` file and add `TAVILY_API_KEY`.
- **Connection refused or model not found:** make sure Ollama is running and you ran both `ollama pull` commands.
- **Web search does not work:** check your Tavily key and your internet connection. Chat and PDF questions still work without it.
- **"No document indexed":** the server restarted. Upload the PDF again.
- **Out of memory or very slow:** close other programs, or use a smaller model in `chatbot.py`.

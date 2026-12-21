import logging
from io import BytesIO
from pathlib import Path
from uuid import uuid4

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage
from langchain_core.runnables import RunnableConfig
from pydantic import BaseModel, Field
from pypdf import PdfReader

from chatbot import chatbot, ingest_pdf, retrieve_all_threads, thread_document_metadata, thread_has_document

MAX_FILE_SIZE = 5 * 1024 * 1024  # 5 MB
MAX_PAGES = 5  # small demo PDFs only
STATIC_DIR = Path(__file__).parent / "static"

app = FastAPI(title="Chatbot API")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    # A new ID is created when the browser does not send one.
    thread_id: str = Field(default_factory=lambda: str(uuid4()), min_length=1, max_length=100)


def make_config(thread_id: str) -> RunnableConfig:
    return {"configurable": {"thread_id": thread_id}}


def text_of(message: BaseMessage) -> str:
    if isinstance(message.content, str):
        return message.content
    parts = [p["text"] for p in message.content if isinstance(p, dict) and p.get("type") == "text"]
    return " ".join(parts)


def check_pdf(data: bytes) -> None:
    if len(data) > MAX_FILE_SIZE:
        raise ValueError(f"PDF is too big. Maximum is {MAX_FILE_SIZE // 1024 // 1024} MB.")
    pages = len(PdfReader(BytesIO(data)).pages)
    if pages > MAX_PAGES:
        raise ValueError(f"PDF has {pages} pages. This demo accepts up to {MAX_PAGES} pages.")


@app.get("/")
def home():
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/health")
def health():
    return {"status": "ok"}


# Plain "def" because SqliteSaver and your retriever code are synchronous.
@app.post("/chat")
def chat(request: ChatRequest):
    result = chatbot.invoke(
        {"messages": [HumanMessage(content=request.message)]},
        config=make_config(request.thread_id),
    )
    return {"thread_id": request.thread_id, "reply": text_of(result["messages"][-1])}


@app.post("/chat/stream")
def chat_stream(request: ChatRequest):
    def generate():
        try:
            for chunk, metadata in chatbot.stream(
                {"messages": [HumanMessage(content=request.message)]},
                config=make_config(request.thread_id),
                stream_mode="messages",
            ):
                # Send only the model's words, not the text returned by the tools.
                if isinstance(metadata, dict) and metadata.get("langgraph_node") == "chat_node" and isinstance(chunk, AIMessage):
                    text = text_of(chunk)
                    if text:
                        yield text
        except Exception:
            # The answer already started, so the only way to tell the user is more text.
            logging.getLogger("uvicorn.error").exception("Chat failed")
            yield "\n\nSorry, something went wrong. Check that Ollama is running, then try again."

    return StreamingResponse(
        generate(),
        media_type="text/plain; charset=utf-8",
        headers={"X-Thread-ID": request.thread_id, "Cache-Control": "no-cache"},
    )


@app.post("/upload")
def upload(file: UploadFile = File(...), thread_id: str | None = Form(None)):
    thread_id = thread_id or str(uuid4())
    name = file.filename or "document.pdf"
    data = file.file.read(MAX_FILE_SIZE + 1)
    message = None
    try:
        check_pdf(data)
        ingest_pdf(data, thread_id, name)  # a new PDF replaces the old one in this chat
    except ValueError as error:
        message = str(error)
    except Exception:
        logging.getLogger("uvicorn.error").exception("PDF upload failed")
        message = "Could not read this PDF."
    if message:
        return {"thread_id": thread_id, "added": [], "skipped": [name], "message": message}
    return {"thread_id": thread_id, "added": [name], "skipped": [], "message": None}


@app.get("/files/{thread_id}")
def files(thread_id: str):
    if not thread_has_document(thread_id):
        return []
    return [thread_document_metadata(thread_id).get("filename", "PDF")]


@app.get("/history/{thread_id}")
def history(thread_id: str):
    state = chatbot.get_state(make_config(thread_id))
    return [
        {"role": m.type, "content": text_of(m)}
        for m in state.values.get("messages", [])
        if m.type in ("human", "ai") and text_of(m)
    ]


@app.get("/threads")
def threads():
    # Every saved chat, newest first.
    chats = []
    for thread_id in retrieve_all_threads():
        messages = chatbot.get_state(make_config(thread_id)).values.get("messages", [])
        if messages:
            chats.append({"thread_id": thread_id, "title": text_of(messages[0])[:40]})
    return chats
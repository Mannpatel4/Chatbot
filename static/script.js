const messages = document.getElementById("messages");
const form = document.getElementById("chat-form");
const input = document.getElementById("input");
const sendButton = document.getElementById("send");
const stopButton = document.getElementById("stop");
const newChatButton = document.getElementById("new-chat");
const threadList = document.getElementById("threads");

// The server creates the ID. The browser remembers it.
let threadId = localStorage.getItem("threadId");
let activeController = null;

const attached = document.getElementById("attached");
const fileInput = document.getElementById("file-input");
const addFilesButton = document.getElementById("add-files");

stopButton.addEventListener("click", () => {
  activeController?.abort();
});

async function showFiles() {
  if (!threadId) return;
  const response = await fetch(`/files/${encodeURIComponent(threadId)}`);
  const names = response.ok ? await response.json() : [];
  attached.textContent = names.length ? `PDF in this chat: ${names.join(", ")}` : "";
}

async function addFiles() {
  const pdfs = [...fileInput.files].filter((f) => /\.pdf$/i.test(f.name));
  fileInput.value = "";
  if (!pdfs.length) return;

  setBusy(true);
  attached.textContent = "Reading PDF...";
  try {
    const data = new FormData();
    data.append("file", pdfs[0]); // one PDF per chat
    if (threadId) data.append("thread_id", threadId);
    const response = await fetch("/upload", { method: "POST", body: data });
    if (!response.ok) throw new Error(`Server returned ${response.status}.`);
    const result = await response.json();
    threadId = result.thread_id;
    localStorage.setItem("threadId", threadId);
    await showFiles();
    if (result.message) attached.textContent = result.message;
  } catch (error) {
    attached.textContent = `Upload failed. ${error.message} Check the terminal.`;
  }
  setBusy(false);
}

addFilesButton.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", addFiles);

function addMessage(role, text) {
  const div = document.createElement("div");
  div.className = `message ${role}`;
  div.textContent = text;
  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;
  return div;
}

function clearAttached() {
  attached.textContent = "";
}

function setBusy(busy) {
  sendButton.disabled = busy;
  stopButton.hidden = !busy || !activeController;
  newChatButton.disabled = busy;
  addFilesButton.disabled = busy;

  // Do not allow switching chats while an answer is arriving.
  for (const button of threadList.children) {
    button.disabled = busy;
  }
}

async function loadThreads() {
  try {
    const response = await fetch("/threads");
    if (!response.ok) throw new Error();
    const chats = await response.json();

    threadList.replaceChildren();
    for (const chat of chats) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = chat.title;
      button.className = chat.thread_id === threadId ? "active" : "";
      button.disabled = sendButton.disabled;
      button.addEventListener("click", () => openThread(chat.thread_id));
      threadList.appendChild(button);
    }
  } catch {
    threadList.textContent = "Could not load chats.";
  }
}

// Resume an old chat: the next message is sent with this ID.
async function openThread(id) {
  clearAttached();
  threadId = id;
  localStorage.setItem("threadId", id);
  messages.replaceChildren();
  await loadHistory();
  await showFiles();
  await loadThreads();
  input.focus();
}

async function loadHistory() {
  if (!threadId) return;
  setBusy(true);
  try {
    const response = await fetch(`/history/${encodeURIComponent(threadId)}`);
    if (!response.ok) throw new Error();
    for (const message of await response.json()) {
      addMessage(message.role, message.content);
    }
  } catch {
    addMessage("ai", "Could not load old messages. Check the server and reload the page.");
  }
  setBusy(false);
}

async function sendMessage(text) {
  addMessage("human", text);
  const reply = addMessage("ai", "Thinking...");

  activeController = new AbortController();
  setBusy(true);

  try {
    const body = { message: text };
    if (threadId) body.thread_id = threadId;

    const response = await fetch("/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: activeController.signal,
    });
    if (!response.ok) throw new Error(`Server returned ${response.status}.`);

    threadId = response.headers.get("X-Thread-ID");
    localStorage.setItem("threadId", threadId);

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let answer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      answer += decoder.decode(value, { stream: true });
      reply.textContent = answer;
      messages.scrollTop = messages.scrollHeight;
    }

    if (!answer) throw new Error("The server returned an empty answer.");
  } catch (error) {
    if (error.name === "AbortError") {
      reply.textContent = "Stopped.";
    } else {
      reply.textContent =
        `No answer received. ${error.message} Open http://127.0.0.1:8000 and check the terminal.`;
    }
  } finally {
    activeController = null;
    setBusy(false);
    await loadThreads();
    input.focus();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || sendButton.disabled) return;
  input.value = "";
  sendMessage(text);
});

newChatButton.addEventListener("click", () => {
  clearAttached();
  threadId = null;
  localStorage.removeItem("threadId");
  messages.replaceChildren();
  loadThreads();
  input.focus();
});

loadHistory().then(showFiles).then(loadThreads);
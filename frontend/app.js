import { BACKEND_URL } from './config.js';

const form = document.querySelector('#chat-form');
const messageInput = document.querySelector('#message');
const inputError = document.querySelector('#input-error');
const characterCount = document.querySelector('#character-count');
const sendButton = document.querySelector('#send-button');
const sendLabel = document.querySelector('#send-label');
const clearButton = document.querySelector('#clear-button');
const conversation = document.querySelector('#conversation');
const emptyState = document.querySelector('#empty-state');
const requestStatus = document.querySelector('#request-status');
const announcement = document.querySelector('#announcement');
const clipboardStatus = document.querySelector('#clipboard-status');
const suggestions = document.querySelectorAll('.suggestion');
const MAX_CHARACTERS = 2000;
const CHAT_TIMEOUT_MS = 315_000; // Backend waits up to 300 seconds for the model.
const timeFormat = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });
let inFlight = false;
let failedRequest = null;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  // User input, model answers and server metadata are always rendered as text, not HTML.
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name) {
  const image = element('img', 'icon');
  image.src = `/assets/icons/ui-${name}.svg`;
  image.alt = '';
  image.setAttribute('aria-hidden', 'true');
  return image;
}

function countCharacters(value) {
  // Pydantic counts Unicode code points, not JavaScript UTF-16 code units.
  return Array.from(value).length;
}

function updateSendState() {
  sendButton.disabled = inFlight || !messageInput.value.trim();
}

function updateCount() {
  const count = countCharacters(messageInput.value);
  characterCount.textContent = `${count} / ${MAX_CHARACTERS}`;
  characterCount.classList.toggle('over-limit', count > MAX_CHARACTERS);
  updateSendState();
}

function setInputError(text = '') {
  inputError.textContent = text;
  inputError.hidden = !text;
  messageInput.setAttribute('aria-invalid', text ? 'true' : 'false');
}

function nearConversationEnd() {
  return conversation.scrollHeight - conversation.scrollTop - conversation.clientHeight < 120;
}

function scrollToEnd() {
  conversation.scrollTop = conversation.scrollHeight;
}

function setBusy(busy) {
  inFlight = busy;
  messageInput.readOnly = busy;
  updateSendState();
  sendLabel.textContent = busy ? 'Menunggu' : 'Kirim';
  clearButton.disabled = busy || !conversation.querySelector('.message');
  for (const suggestion of suggestions) suggestion.disabled = busy;
  for (const retry of conversation.querySelectorAll('.retry-button')) retry.disabled = busy;
  form.setAttribute('aria-busy', String(busy));
}

function messageArticle(kind, author) {
  const article = element('article', `message message-${kind}`);
  article.setAttribute('aria-label', `Pesan ${author}`);
  const meta = element('div', 'message-meta');
  const time = element('time', 'message-time', timeFormat.format(new Date()));
  time.dateTime = new Date().toISOString();
  meta.append(element('span', 'message-author', author), time);
  article.append(meta);
  return article;
}

function appendQuestion(text) {
  const article = messageArticle('user', 'Anda');
  const content = element('div', 'message-content');
  content.append(element('p', 'message-text', text));
  article.append(content);
  conversation.append(article);
  return article;
}

function appendPending() {
  const article = messageArticle('assistant', 'Chatbot UPJ');
  article.classList.add('message-pending');
  const content = element('div', 'pending-content');
  const spinner = element('span', 'spinner');
  spinner.setAttribute('aria-hidden', 'true');
  const copy = element('div');
  const note = element('p', 'pending-note', 'Permintaan dikirim ke model. Mohon tunggu.');
  copy.append(element('p', 'pending-title', 'Menunggu jawaban'), note);
  content.append(spinner, copy);
  article.append(content);
  conversation.append(article);
  return { article, note };
}

function addCopyButton(article, answer) {
  const actions = element('div', 'message-actions');
  const button = element('button', 'copy-button button-icon');
  button.type = 'button';
  button.title = 'Salin jawaban';
  const label = element('span', '', 'Salin jawaban');
  button.append(icon('copy'), label);
  button.addEventListener('click', async () => {
    button.disabled = true;
    clipboardStatus.textContent = '';
    try {
      await navigator.clipboard.writeText(answer);
      button.dataset.copied = 'true';
      button.firstElementChild.replaceWith(icon('check'));
      label.textContent = 'Tersalin';
      clipboardStatus.textContent = 'Jawaban berhasil disalin.';
    } catch {
      label.textContent = 'Gagal menyalin';
      clipboardStatus.textContent = 'Tidak dapat menyalin otomatis. Pilih teks jawaban lalu salin secara manual.';
    } finally {
      button.disabled = false;
      window.setTimeout(() => {
        delete button.dataset.copied;
        button.firstElementChild.replaceWith(icon('copy'));
        label.textContent = 'Salin jawaban';
      }, 2500);
    }
  });
  actions.append(button);
  article.append(actions);
}

function appendAnswer(data) {
  const article = messageArticle('assistant', 'Chatbot UPJ');
  const content = element('div', 'message-content');
  content.append(element('p', 'message-text', data.answer));
  article.append(content);
  if (data.truncated) {
    const warning = element('p', 'truncated-note');
    warning.append(icon('circle-alert'), element('span', '', 'Jawaban terpotong karena batas keluaran model. Ajukan pertanyaan yang lebih spesifik.'));
    article.append(warning);
  }
  addCopyButton(article, data.answer);
  conversation.append(article);
}

function failureMessage(status) {
  switch (status) {
    case 422: return 'Pertanyaan tidak valid. Gunakan 1–2.000 karakter dan jangan hanya mengisi spasi.';
    case 429:
    case 503: return 'Layanan model sedang membatasi permintaan atau belum tersedia. Silakan coba lagi nanti.';
    case 504: return 'Model belum dapat dihubungi atau waktu tunggu habis. Server mungkin sedang memulai. Silakan coba lagi.';
    case 502: return 'Backend tidak menerima jawaban yang valid dari model. Silakan coba lagi nanti.';
    case 500: return 'Terjadi kesalahan pada server. Silakan coba lagi nanti.';
    default: return 'Permintaan gagal diproses. Silakan coba lagi.';
  }
}

function appendFailure(text, context) {
  const article = element('article', 'message message-error');
  const title = element('div', 'error-title');
  title.append(icon('circle-alert'), element('strong', '', 'Jawaban belum tersedia'));
  article.append(title, element('p', 'message-text', text));
  const retry = element('button', 'retry-button button button-secondary', 'Coba kirim lagi');
  retry.type = 'button';
  retry.prepend(icon('refresh-cw'));
  // Retry the current composer, so an edited draft is never silently overwritten.
  retry.addEventListener('click', () => {
    if (!inFlight) form.requestSubmit();
  });
  article.append(retry);
  conversation.append(article);
  failedRequest = { ...context, errorArticle: article };
}

function validResponse(data) {
  return data !== null && typeof data === 'object'
    && typeof data.answer === 'string' && data.answer.trim().length > 0
    && typeof data.model === 'string'
    && typeof data.duration_seconds === 'number' && Number.isFinite(data.duration_seconds)
    && data.duration_seconds >= 0 && typeof data.truncated === 'boolean';
}

async function submitQuestion(event) {
  event.preventDefault();
  if (inFlight) return;
  const raw = messageInput.value;
  const count = countCharacters(raw);
  if (!raw.trim()) {
    setInputError();
    return;
  }
  if (count > MAX_CHARACTERS) {
    setInputError('Pertanyaan melebihi 2.000 karakter. Ringkas pertanyaan sebelum mengirim.');
    messageInput.focus();
    return;
  }

  setInputError();
  emptyState.hidden = true;
  let questionArticle;
  if (failedRequest && failedRequest.raw === raw && failedRequest.errorArticle.isConnected) {
    questionArticle = failedRequest.questionArticle;
    failedRequest.errorArticle.remove();
  } else {
    questionArticle = appendQuestion(raw.trim());
  }
  failedRequest = null;
  const refocus = document.activeElement === messageInput || document.activeElement === sendButton;
  setBusy(true);
  requestStatus.textContent = 'Pertanyaan sedang diproses.';
  const pending = appendPending();
  scrollToEnd();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), CHAT_TIMEOUT_MS);
  const slowNotice = window.setTimeout(() => {
    pending.note.textContent = 'Model mungkin sedang memulai. Waktu tunggu dapat mencapai 5 menit.';
  }, 30_000);
  let status = null;
  try {
    const response = await fetch(`${BACKEND_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: raw.trim() }),
      signal: controller.signal,
    });
    status = response.status;
    if (!response.ok) throw new Error(failureMessage(status));
    const data = await response.json().catch(() => null);
    if (!validResponse(data)) throw new Error('Format jawaban dari server tidak valid. Silakan coba lagi nanti.');
    const shouldScroll = nearConversationEnd();
    pending.article.remove();
    appendAnswer(data);
    messageInput.value = '';
    updateCount();
    requestStatus.textContent = '';
    if (shouldScroll) scrollToEnd();
  } catch (error) {
    const shouldScroll = nearConversationEnd();
    pending.article.remove();
    let text;
    if (controller.signal.aborted) {
      text = 'Waktu tunggu habis. Pertanyaan tetap tersimpan di kolom input; silakan coba lagi.';
    } else if (status === null) {
      text = 'Tidak dapat terhubung ke backend. Periksa koneksi atau pastikan server berjalan, lalu coba lagi.';
    } else {
      text = error.message;
    }
    appendFailure(text, { raw, questionArticle });
    requestStatus.textContent = 'Permintaan gagal. Pertanyaan Anda tetap tersedia untuk diperbaiki atau dikirim ulang.';
    if (shouldScroll) scrollToEnd();
  } finally {
    window.clearTimeout(timeout);
    window.clearTimeout(slowNotice);
    setBusy(false);
    if (refocus) messageInput.focus({ preventScroll: true });
  }
}

form.addEventListener('submit', submitQuestion);
messageInput.addEventListener('input', () => {
  updateCount();
  if (!inputError.hidden) setInputError();
});
messageInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    if (!inFlight) form.requestSubmit();
  }
});

for (const suggestion of suggestions) {
  suggestion.addEventListener('click', () => {
    messageInput.value = suggestion.dataset.question;
    setInputError();
    updateCount();
    messageInput.focus();
  });
}

clearButton.addEventListener('click', () => {
  if (inFlight) return;
  for (const article of conversation.querySelectorAll('.message')) article.remove();
  emptyState.hidden = false;
  failedRequest = null;
  requestStatus.textContent = '';
  clipboardStatus.textContent = '';
  setInputError();
  setBusy(false);
  announcement.textContent = 'Riwayat chat di halaman ini telah dibersihkan.';
  messageInput.focus({ preventScroll: true });
});

updateCount();

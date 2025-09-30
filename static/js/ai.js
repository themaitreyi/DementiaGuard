'use strict';

let sending = false;
let history = [];
let recognition = null;
let speakingUtterance = null;

function el(id) { return document.getElementById(id); }

function appendMessage(role, text) {
    const ms = el('messages');
    const div = document.createElement('div');
    div.className = `msg ${role}`;
    div.textContent = text;
    ms.appendChild(div);
    ms.scrollTop = ms.scrollHeight;
    return div; // Return element for streaming updates
}

function setStatus(text) {
    const s = el('status');
    if (s) s.textContent = text;
}

function canUseSTT() {
    return 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window;
}

function canUseTTS() {
    return 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
}

function speak(text) {
    const ttsEnabled = el('ttsToggle') && el('ttsToggle').checked;
    if (!ttsEnabled || !canUseTTS() || !text) return;
    try {
        // Stop any ongoing speech
        if (window.speechSynthesis.speaking) {
            window.speechSynthesis.cancel();
        }
        speakingUtterance = new SpeechSynthesisUtterance(text);
        speakingUtterance.lang = navigator.language || 'en-US';
        speakingUtterance.rate = 1.0;
        speakingUtterance.pitch = 1.0;
        window.speechSynthesis.speak(speakingUtterance);
    } catch (e) {
        console.warn('TTS error:', e);
    }
}

function startSTT() {
    if (!canUseSTT()) {
        alert('Speech recognition is not supported in this browser. Please use Chrome on desktop or Android.');
        return;
    }
    try {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        recognition = new SR();
        recognition.lang = navigator.language || 'en-US';
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        let interim = '';
        recognition.onstart = () => setStatus('Listening...');
        recognition.onerror = (e) => {
            console.warn('STT error', e);
            setStatus('Ready to help');
        };
        recognition.onresult = (event) => {
            let finalText = '';
            interim = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const res = event.results[i];
                if (res.isFinal) finalText += res[0].transcript;
                else interim += res[0].transcript;
            }
            el('chatInput').value = (finalText || interim).trim();
        };
        recognition.onend = () => {
            setStatus('Processing...');
            const content = (el('chatInput').value || '').trim();
            if (content) send(content);
            else setStatus('Ready to help');
        };
        recognition.start();
    } catch (e) {
        console.warn('STT init error:', e);
        setStatus('Ready to help');
    }
}

async function send(contentOverride) {
    if (sending) return;
    const API_BASE_URL = (window.APP_CONFIG && window.APP_CONFIG.API_BASE_URL) || '';
    const input = el('chatInput');
    const content = (contentOverride != null ? contentOverride : (input.value || '').trim());
    if (!content) return;

    // Push user message
    history.push({ role: 'user', content });
    appendMessage('user', content);
    if (!contentOverride) input.value = '';

    // Prepare assistant message container for streaming
    const assistantEl = appendMessage('assistant', '');

    try {
        sending = true;
        setStatus('Thinking...');
        const res = await fetch(`${API_BASE_URL}/api/ai_chat_stream`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: content, messages: history })
        });

        if (!res.ok || !res.body) {
            // Fallback to non-streaming endpoint
            const r = await fetch(`${API_BASE_URL}/api/ai_chat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: content, messages: history })
            });
            const data = await r.json();
            const text = data.reply || data.error || 'Error';
            assistantEl.textContent = text;
            history.push({ role: 'assistant', content: text });
            speak(text);
            return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let full = '';
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            const chunk = decoder.decode(value, { stream: true });
            full += chunk;
            assistantEl.textContent = full;
        }
        history.push({ role: 'assistant', content: full });
        speak(full);
    } catch (err) {
        console.error('Chat error', err);
        assistantEl.textContent = 'Network error';
    } finally {
        sending = false;
        setStatus('Ready to help');
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const btn = el('sendBtn');
    const input = el('chatInput');
    const micBtn = el('micBtn');
    const clearBtn = el('clearBtn');

    if (btn) btn.onclick = () => send();
    if (input) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
    if (micBtn) micBtn.onclick = startSTT;
    if (clearBtn) clearBtn.onclick = () => { el('messages').innerHTML = ''; history = []; };
    setStatus('Ready to help');
});


'use strict';

let sending = false;

function appendMessage(role, text) {
    const messages = document.getElementById('messages');
    const div = document.createElement('div');
    div.className = `msg ${role}`;
    div.textContent = text;
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
}

function setStatus(text) {
    const el = document.getElementById('status');
    el.textContent = text;
}

document.addEventListener('DOMContentLoaded', () => {
    const API_BASE_URL = (window.APP_CONFIG && window.APP_CONFIG.API_BASE_URL) || '';
    const input = document.getElementById('chatInput');
    const btn = document.getElementById('sendBtn');

    function send() {
        if (sending) return;
        const content = (input.value || '').trim();
        if (!content) return;
        appendMessage('user', content);
        input.value = '';
        sending = true;
        setStatus('Thinking...');
        fetch(`${API_BASE_URL}/api/ai_chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: content })
        }).then(r => r.json()).then(data => {
            if (data.reply) appendMessage('assistant', data.reply);
            else appendMessage('assistant', data.error || 'Error');
        }).catch(err => {
            appendMessage('assistant', 'Network error');
        }).finally(() => {
            sending = false;
            setStatus('Ready');
        });
    }

    btn.onclick = send;
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') send();
    });
});


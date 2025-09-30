import React, { useEffect, useMemo, useRef, useState } from 'react'

const API_BASE = import.meta.env.VITE_API_BASE || ''

export default function App() {
  const [messages, setMessages] = useState([
    { role: 'system', content: 'Welcome to the AI chat! Ask anything about brain health.' },
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const listRef = useRef(null)
  const recognitionRef = useRef(null)

  useEffect(() => {
    // Auto-scroll
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [messages, loading])

  const canSTT = useMemo(() => {
    return (
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition)
    )
  }, [])

  function speak(text) {
    try {
      if (!('speechSynthesis' in window)) return
      const u = new SpeechSynthesisUtterance(text)
      u.lang = navigator.language || 'en-US'
      window.speechSynthesis.speak(u)
    } catch {}
  }

  async function sendMessage(e) {
    e?.preventDefault()
    const content = input.trim()
    if (!content || loading) return
    setError('')
    const next = [...messages, { role: 'user', content }]
    setMessages(next)
    setInput('')
    setLoading(true)
    try {
      const res = await fetch(`${API_BASE}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: next.filter(m => m.role !== 'system') })
      })
      if (!res.ok) throw new Error('bad_status')
      const data = await res.json()
      const reply = data.reply || 'The assistant is currently unavailable, please try again later.'
      setMessages(prev => [...prev, { role: 'assistant', content: reply }])
      speak(reply)
    } catch (err) {
      setError('The assistant is currently unavailable, please try again later.')
      setMessages(prev => [...prev, { role: 'assistant', content: 'The assistant is currently unavailable, please try again later.' }])
    } finally {
      setLoading(false)
    }
  }

  function startSTT() {
    if (!canSTT) return
    try {
      const SpeechAPI = window.SpeechRecognition || window.webkitSpeechRecognition
      const rec = new SpeechAPI()
      recognitionRef.current = rec
      rec.lang = navigator.language || 'en-US'
      rec.maxAlternatives = 1
      rec.interimResults = true
      let interim = ''
      rec.onresult = (event) => {
        let final = ''
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const t = event.results[i][0].transcript
          if (event.results[i].isFinal) final += t + ' '
          else interim += t
        }
        setInput((final || interim).trim())
      }
      rec.onerror = () => {
        recognitionRef.current = null
      }
      rec.onend = () => {
        recognitionRef.current = null
      }
      rec.start()
    } catch {
      recognitionRef.current = null
    }
  }

  function stopSTT() {
    try {
      recognitionRef.current?.stop()
    } catch {}
    recognitionRef.current = null
  }

  return (
    <div className="page">
      <header>
        <h1>AI Chat</h1>
        <div className="hint">Secure backend + React frontend (STT/TTS)</div>
      </header>

      <main>
        <div className="messages" ref={listRef}>
          {messages.map((m, i) => (
            <div key={i} className={`msg ${m.role}`}>
              <div className="bubble">{m.content}</div>
            </div>
          ))}
          {loading && <div className="msg assistant"><div className="bubble loading">Thinking…</div></div>}
        </div>

        {error && <div className="error">{error}</div>}

        <form className="inputRow" onSubmit={sendMessage}>
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="Type your message…"
          />
          <button type="submit" disabled={loading}>Send</button>
          {canSTT && (
            recognitionRef.current ? (
              <button type="button" className="secondary" onClick={stopSTT}>Stop</button>
            ) : (
              <button type="button" className="secondary" onClick={startSTT}>Speak</button>
            )
          )}
        </form>
      </main>
      <footer>
        <a href="https://openrouter.ai/" target="_blank">OpenRouter</a> · <a href="https://vercel.com" target="_blank">Vercel</a>
      </footer>
    </div>
  )
}

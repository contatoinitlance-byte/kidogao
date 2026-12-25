import { useState } from 'react'
import { ArrowLeft, LogIn } from 'lucide-react'
import { api } from '../api.js'

export default function LoginScreen({ onBack, onAuthenticated }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    try {
      const result = await api('/api/session', { method: 'POST', body: { username, password } })
      onAuthenticated(result.user)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="login-screen container">
      <button className="checkout__back" onClick={onBack}><ArrowLeft size={18} /> Voltar ao início</button>
      <form className="login-screen__card" onSubmit={submit}>
        <LogIn size={30} />
        <span className="checkout__eyebrow">ÁREA DA EQUIPE</span>
        <h1 className="script">Acesso Kidogão</h1>
        <p>Entre como administrador ou entregador.</p>
        <label htmlFor="login-username">Identificador de login</label>
        <input id="login-username" autoComplete="username" maxLength="120" required value={username} onChange={(event) => setUsername(event.target.value)} />
        <label htmlFor="login-password">Senha</label>
        <input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        {error && <p className="login-screen__error" role="alert">{error}</p>}
        <button className="btn btn--yellow btn--block" type="submit" disabled={submitting}>
          {submitting ? 'Verificando…' : 'Entrar'}
        </button>
      </form>
    </section>
  )
}

import { useState } from 'react'
import { ArrowLeft, CircleUserRound } from 'lucide-react'
import { api } from '../api.js'

export default function CustomerAuthScreen({ onBack, onAuthenticated }) {
  const [mode, setMode] = useState('register')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [errorCode, setErrorCode] = useState('')
  const [notice, setNotice] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    setErrorCode('')
    setNotice('')
    try {
      const registering = mode === 'register'
      const result = await api(registering ? '/api/customers' : '/api/session', {
        method: 'POST',
        body: registering ? { name, email, password } : { username: email, password },
      })
      if (result.confirmationRequired) {
        setMode('login')
        setPassword('')
        setNotice(`Enviamos um link de confirmação para ${result.email}. Confirme o e-mail antes de entrar.`)
        return
      }
      onAuthenticated(result.user)
    } catch (requestError) {
      setError(requestError.message)
      setErrorCode(requestError.code || '')
    } finally {
      setSubmitting(false)
    }
  }

  const resendConfirmation = async () => {
    setSubmitting(true)
    setError('')
    setErrorCode('')
    setNotice('')
    try {
      const result = await api('/api/customers/resend-confirmation', {
        method: 'POST',
        body: { email },
      })
      setNotice(result.message)
    } catch (requestError) {
      setError(requestError.message)
      setErrorCode(requestError.code || '')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="login-screen container">
      <button className="checkout__back" onClick={onBack}><ArrowLeft size={18} /> Voltar ao início</button>
      <form className="login-screen__card" onSubmit={submit}>
        <CircleUserRound size={32} />
        <span className="checkout__eyebrow">SUA CONTA KIDOGÃO</span>
        <h1 className="script">{mode === 'register' ? 'Crie sua conta' : 'Bem-vindo de volta'}</h1>
        <p>{mode === 'register' ? 'Cadastre-se para pedir e acompanhar suas compras.' : 'Entre com seu e-mail ou identificador da equipe.'}</p>
        {mode === 'register' && (
          <>
            <label htmlFor="customer-register-name">Nome completo</label>
            <input id="customer-register-name" autoComplete="name" maxLength="100" required value={name} onChange={(event) => setName(event.target.value)} />
          </>
        )}
        <label htmlFor="customer-register-email">{mode === 'register' ? 'E-mail' : 'E-mail ou identificador'}</label>
        <input id="customer-register-email" type={mode === 'register' ? 'email' : 'text'} autoComplete={mode === 'register' ? 'email' : 'username'} maxLength="254" required value={email} onChange={(event) => setEmail(event.target.value)} />
        <label htmlFor="customer-register-password">Senha</label>
        <input id="customer-register-password" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} minLength={mode === 'register' ? 12 : undefined} required value={password} onChange={(event) => setPassword(event.target.value)} />
        {mode === 'register' && <small className="customer-auth__hint">Use pelo menos 12 caracteres.</small>}
        {error && <p className="login-screen__error" role="alert">{error}</p>}
        {notice && <p className="customer-auth__notice" role="status">{notice}</p>}
        <button className="btn btn--yellow btn--block" type="submit" disabled={submitting}>
          {submitting ? 'Aguarde…' : mode === 'register' ? 'Criar conta' : 'Entrar'}
        </button>
        {errorCode === 'email_not_confirmed' && mode === 'login' && (
          <button className="customer-auth__link" type="button" onClick={resendConfirmation} disabled={submitting}>
            Reenviar e-mail de confirmação
          </button>
        )}
        <button className="customer-auth__link" type="button" onClick={() => { setError(''); setMode(mode === 'register' ? 'login' : 'register') }}>
          {mode === 'register' ? 'Já tenho uma conta' : 'Ainda não tenho cadastro'}
        </button>
      </form>
    </section>
  )
}

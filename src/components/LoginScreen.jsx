import { useState } from 'react'
import { ArrowLeft, LogIn } from 'lucide-react'

export default function LoginScreen({ onBack }) {
  const [submitted, setSubmitted] = useState(false)

  return (
    <section className="login-screen container">
      <button className="checkout__back" onClick={onBack}><ArrowLeft size={18} /> Voltar ao início</button>
      <form className="login-screen__card" onSubmit={(event) => { event.preventDefault(); setSubmitted(true) }}>
        <LogIn size={30} />
        <h1 className="script">Que bom ter você aqui!</h1>
        <p>Entre com seus dados para continuar.</p>
        <label htmlFor="login-email">E-mail</label>
        <input id="login-email" type="email" autoComplete="email" placeholder="voce@exemplo.com" required />
        <label htmlFor="login-password">Senha</label>
        <input id="login-password" type="password" autoComplete="current-password" placeholder="Sua senha" required />
        <button className="btn btn--yellow btn--block" type="submit">Entrar</button>
        {submitted && <p className="login-screen__notice" role="status">A autenticação ainda não está conectada.</p>}
      </form>
    </section>
  )
}

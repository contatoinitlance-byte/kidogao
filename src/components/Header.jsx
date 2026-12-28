import { useState } from 'react'
import { ShoppingCart, Menu, X, CircleUserRound } from 'lucide-react'
import Logo from './Logo.jsx'

export default function Header({ count, user, onHome, onMenu, onCart, onAccount }) {
  const [open, setOpen] = useState(false)
  const links = [
    ['Início', onHome],
    ['Cardápio', onMenu],
    ['Como funciona', () => { onHome(); setTimeout(() => document.getElementById('como-funciona')?.scrollIntoView({ behavior: 'smooth' }), 0) }],
    ['Carrinho', onCart],
  ]
  return (
    <header className="header" id="inicio">
      <div className="container header__row">
        <button className="header__home" onClick={onHome} aria-label="Kidogão - início"><Logo /></button>
        <nav className={`nav ${open ? 'is-open' : ''}`} aria-label="Principal">
          {links.map(([text, action]) => <button key={text} onClick={() => { action(); setOpen(false) }}>{text}</button>)}
        </nav>
        <div className="header__actions">
          <button className="account-icon" onClick={onAccount} aria-label={user?.role === 'customer' ? 'Minha conta' : 'Entrar ou criar conta'}>
            <CircleUserRound size={30} strokeWidth={1.8} />
          </button>
          <button onClick={onCart} className="cart-icon" aria-label={`Carrinho com ${count} itens`}>
            <ShoppingCart size={34} strokeWidth={1.8} />
            <span className="badge">{count}</span>
          </button>
          <button className="menu-btn" onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Abrir menu">
            {open ? <X size={36} strokeWidth={1.8} /> : <Menu size={36} strokeWidth={1.8} />}
          </button>
        </div>
      </div>
    </header>
  )
}

import { UtensilsCrossed, ChevronRight, CircleUserRound } from 'lucide-react'
import pizzaHero from '../images/pizza-hero.webp'

export default function Hero({ onMenu, onLogin }) {
  return (
    <section className="hero">
      <div className="hero__blob" />
      <div className="container hero__grid">
        <div className="hero__text">
          <span className="dash" />
          <p className="hero__hello">Bem-vindo ao</p>
          <h1 className="script hero__title">Kidogão!<i /></h1>
          <p className="hero__desc">Sabor incrível, qualidade sempre e o <b>melhor lanche</b> para você!</p>
          <div className="hero__actions">
            <button onClick={onLogin} className="btn btn--login"><CircleUserRound size={18} /> Entrar ou cadastrar</button>
            <button onClick={onMenu} className="btn btn--yellow"><UtensilsCrossed size={26} /> Ver cardápio <ChevronRight size={22} /></button>
          </div>
        </div>
        <div className="hero__img">
          <svg className="sparks" viewBox="0 0 60 50" aria-hidden="true"><path d="M5 30 L28 40 M20 8 L38 28 M42 4 L50 22" stroke="#F9B700" strokeWidth="6" strokeLinecap="round" fill="none"/></svg>
          <img src={pizzaHero} alt="Fatia de pizza de pepperoni com queijo derretendo" />
        </div>
      </div>
    </section>
  )
}

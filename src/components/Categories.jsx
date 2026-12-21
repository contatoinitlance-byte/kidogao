import * as Icons from 'lucide-react'
import { ChevronRight, ChevronLeft } from 'lucide-react'
import { categories } from '../data/menu.js'
import SectionTitle from './SectionTitle.jsx'

export default function Categories({ onSelect }) {
  const go = (category) => onSelect(category.id)
  return (
    <section className="cats" id="cardapio">
      <div className="container">
        <SectionTitle sub="Escolha o que mais te agrada!">Nossas delícias</SectionTitle>
        <div className="cats__wrap">
          <span className="arrow arrow--l" aria-hidden="true"><ChevronLeft /></span>
          <div className="cats__track">
            {categories.map((c) => {
              const Icon = Icons[c.icon]
              return (
                <button key={c.id} className="card" onClick={() => go(c)}>
                  <img src={c.img} alt={c.label} loading="lazy" />
                  <span className="card__label"><Icon size={26} strokeWidth={1.7} />{c.label}<ChevronRight size={20} /></span>
                </button>
              )
            })}
          </div>
          <span className="arrow arrow--r" aria-hidden="true"><ChevronRight /></span>
        </div>
      </div>
    </section>
  )
}
